// The tools inside the real AI SDK loop: generateText, streamText and ToolLoopAgent with a mock
// language model, including tool approval (approve executes, deny sends no write).
import { generateText, isStepCount, type ModelMessage, streamText, ToolLoopAgent } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { NODERINGS_WRITE_TOOLS, nodeRingsToolApproval } from "../src/index.js";
import { fakeApi, VM_ID } from "./fake-api.js";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function toolCall(toolName: string, input: unknown) {
  return {
    content: [{ type: "tool-call" as const, toolCallId: "call-1", toolName, input: JSON.stringify(input) }],
    finishReason: { unified: "tool-calls" as const, raw: undefined },
    usage,
    warnings: [],
  };
}

const text = (t: string) => ({
  content: [{ type: "text" as const, text: t }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage,
  warnings: [],
});

/** Streams the same results as `toolCall` / `text`, one per doStream call. */
function streamOf(result: ReturnType<typeof toolCall> | ReturnType<typeof text>) {
  const parts: unknown[] = [{ type: "stream-start", warnings: [] }];
  for (const c of result.content) {
    if (c.type === "text")
      parts.push({ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: c.text }, { type: "text-end", id: "t" });
    else parts.push(c);
  }
  parts.push({ type: "finish", finishReason: result.finishReason, usage });
  return {
    stream: new ReadableStream({
      start(controller) {
        for (const p of parts) controller.enqueue(p);
        controller.close();
      },
    }),
  };
}

const snapshotCall = toolCall("noderings_create_snapshot", { vmId: VM_ID, description: "before upgrade", confirm: true });

describe("nodeRingsToolApproval", () => {
  it("asks for approval on every write tool and nothing else", () => {
    const api = fakeApi();
    const tools = api.tools({ mode: "read-write", allowDestructive: true });
    const approval = nodeRingsToolApproval({ ...tools, my_other_tool: {} });
    expect(Object.keys(approval).sort()).toEqual([...NODERINGS_WRITE_TOOLS].sort());
    expect(approval.noderings_create_virtual_machine).toEqual({
      type: "user-approval",
      reason: "Orders a new virtual machine. This spends money.",
    });
    expect(nodeRingsToolApproval(api.tools())).toEqual({});
  });
});

describe("generateText", () => {
  it("runs a read tool and finishes with text", async () => {
    const api = fakeApi();
    const model = new MockLanguageModelV4({
      doGenerate: [toolCall("noderings_list_virtual_machines", { status: "started" }), text("You have 1 server.")],
    });
    const result = await generateText({ model, tools: api.tools(), stopWhen: isStepCount(5), prompt: "servers?" });
    expect(result.text).toBe("You have 1 server.");
    expect(api.requests.map((r) => `${r.method} ${r.path}`)).toEqual(["GET /v1/virtual-machines"]);
    const toolResult = result.steps[0]!.toolResults[0]!;
    expect(toolResult.output).toMatchObject({ virtualMachines: [{ hostname: "web-1", status: "started" }], total: 1 });
  });

  it("a write tool waits for approval; approving executes it", async () => {
    const api = fakeApi();
    const tools = api.tools({ mode: "read-write" });
    const toolApproval = nodeRingsToolApproval(tools);
    const prompt: ModelMessage[] = [{ role: "user", content: "snapshot web-1" }];

    const first = await generateText({
      model: new MockLanguageModelV4({ doGenerate: [snapshotCall] }),
      tools,
      toolApproval,
      stopWhen: isStepCount(5),
      messages: prompt,
    });
    const request = first.content.find((p) => p.type === "tool-approval-request");
    expect(request).toMatchObject({ type: "tool-approval-request", reason: "Creates a snapshot of a virtual machine's disk." });
    expect(api.requests).toHaveLength(0);

    const second = await generateText({
      model: new MockLanguageModelV4({ doGenerate: [text("Snapshot started.")] }),
      tools,
      toolApproval,
      stopWhen: isStepCount(5),
      messages: [
        ...prompt,
        ...first.response.messages,
        { role: "tool", content: [{ type: "tool-approval-response", approvalId: request!.approvalId, approved: true }] },
      ],
    });
    expect(second.text).toBe("Snapshot started.");
    expect(api.writes().map((r) => `${r.method} ${r.path}`)).toEqual([`POST /v1/virtual-machines/${VM_ID}/snapshots`]);
  });

  it("denying sends no write", async () => {
    const api = fakeApi();
    const tools = api.tools({ mode: "read-write" });
    const toolApproval = nodeRingsToolApproval(tools);
    const prompt: ModelMessage[] = [{ role: "user", content: "snapshot web-1" }];
    const first = await generateText({
      model: new MockLanguageModelV4({ doGenerate: [snapshotCall] }),
      tools,
      toolApproval,
      messages: prompt,
    });
    const request = first.content.find((p) => p.type === "tool-approval-request")!;
    const second = await generateText({
      model: new MockLanguageModelV4({ doGenerate: [text("OK, not doing it.")] }),
      tools,
      toolApproval,
      stopWhen: isStepCount(5),
      messages: [
        ...prompt,
        ...first.response.messages,
        { role: "tool", content: [{ type: "tool-approval-response", approvalId: request.approvalId, approved: false, reason: "no" }] },
      ],
    });
    expect(second.text).toBe("OK, not doing it.");
    expect(api.requests).toHaveLength(0);
  });
});

describe("streamText", () => {
  it("emits an approval request and sends nothing", async () => {
    const api = fakeApi();
    const tools = api.tools({ mode: "read-write" });
    const result = streamText({
      model: new MockLanguageModelV4({ doStream: [streamOf(snapshotCall)] as never }),
      tools,
      toolApproval: nodeRingsToolApproval(tools),
      prompt: "snapshot web-1",
    });
    const types: string[] = [];
    for await (const part of result.stream) types.push(part.type);
    expect(types).toContain("tool-approval-request");
    expect(api.requests).toHaveLength(0);
  });
});

describe("ToolLoopAgent", () => {
  it("runs read tools and stops for approval on writes", async () => {
    const api = fakeApi();
    const tools = api.tools({ mode: "read-write" });
    const agent = new ToolLoopAgent({
      model: new MockLanguageModelV4({ doGenerate: [toolCall("noderings_get_account", {}), snapshotCall] }),
      tools,
      toolApproval: nodeRingsToolApproval(tools),
      stopWhen: isStepCount(5),
    });
    const result = await agent.generate({ prompt: "who am I, then snapshot web-1" });
    expect(result.steps[0]!.toolResults[0]!.output).toMatchObject({ organization: { name: "Example Org" } });
    expect(result.content.some((p) => p.type === "tool-approval-request")).toBe(true);
    expect(api.writes()).toHaveLength(0);
  });
});
