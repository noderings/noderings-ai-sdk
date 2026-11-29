import type { NodeRings } from "noderings";
import type { z } from "zod/v4";
import type { ResolvedOptions } from "./options.js";

/** `read` tools only read; `write` tools change something; `destructive` tools delete or erase. */
export type ToolKind = "read" | "write" | "destructive";

export interface ToolContext {
  /** The NodeRings client, created on first use. */
  client: () => NodeRings;
  options: ResolvedOptions;
  /** The AI SDK abort signal of this tool call. */
  signal: AbortSignal | undefined;
}

export interface ToolDefinition<S extends z.ZodType = z.ZodType> {
  name: string;
  kind: ToolKind;
  description: string;
  inputSchema: S;
  /** Shown to the user next to an approval request (write and destructive tools). */
  approvalReason?: string;
  run: (input: z.output<S>, ctx: ToolContext) => Promise<Record<string, unknown>>;
}

export function defineTool<S extends z.ZodType>(def: ToolDefinition<S>): ToolDefinition<S> {
  return def;
}
