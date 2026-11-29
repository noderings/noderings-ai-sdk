import { nodeRingsToolApproval, nodeRingsTools } from "@noderings/ai-sdk";
import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type UIMessage } from "ai";

// Creating a virtual machine with wait=true can take minutes; prefer wait=false and polling on
// serverless, or raise this within your plan's limit.
export const maxDuration = 60;

// Server-side only: the token comes from NODERINGS_TOKEN (never a NEXT_PUBLIC_ variable).
const tools = nodeRingsTools({ mode: "read-write", vmTagScope: "agent-managed" });

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json();

  const result = streamText({
    model: "openai/gpt-5-mini", // a Vercel AI Gateway model id; any tool-calling model works
    system:
      "You manage NodeRings servers. Quote prices only from noderings_search_plans. " +
      "When a tool execution is not approved, do not retry it.",
    messages: await convertToModelMessages(messages),
    tools,
    toolApproval: nodeRingsToolApproval(tools), // every write tool waits for the user
    stopWhen: isStepCount(8),
  });

  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
