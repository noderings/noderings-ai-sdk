import { BY_NAME } from "./registry.js";

export type NodeRingsToolApproval = Record<string, { type: "user-approval"; reason: string }>;

/**
 * A `toolApproval` map for `generateText`, `streamText` and `ToolLoopAgent`: every NodeRings
 * tool in `tools` that changes something waits for the user's approval. Read tools and tools
 * that are not NodeRings tools are left out (no approval needed).
 *
 * ```ts
 * const tools = nodeRingsTools({ mode: "read-write" });
 * streamText({ model, tools, toolApproval: nodeRingsToolApproval(tools) });
 * ```
 */
export function nodeRingsToolApproval(tools: Record<string, unknown>): NodeRingsToolApproval {
  const out: NodeRingsToolApproval = {};
  for (const name of Object.keys(tools)) {
    const def = BY_NAME.get(name);
    if (!def || def.kind === "read") continue;
    out[name] = { type: "user-approval", reason: def.approvalReason ?? "Changes resources in your NodeRings organization." };
  }
  return out;
}
