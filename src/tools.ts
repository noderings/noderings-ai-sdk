import { type Tool, type ToolSet, tool } from "ai";
import { NodeRings } from "noderings";
import type { ToolContext } from "./define.js";
import { isAbort, messageFor } from "./errors.js";
import { clean } from "./format.js";
import { type NodeRingsToolsOptions, type ResolvedOptions, resolveOptions } from "./options.js";
import { type AnyDefinition, BY_NAME, DEFINITIONS } from "./registry.js";
import { VERSION } from "./version.js";

/** Names of all NodeRings tools. */
export type NodeRingsToolName =
  | "noderings_search_plans"
  | "noderings_get_plan"
  | "noderings_list_locations"
  | "noderings_compare_providers"
  | "noderings_list_distros"
  | "noderings_list_ssh_keys"
  | "noderings_list_virtual_machines"
  | "noderings_get_virtual_machine"
  | "noderings_list_snapshots"
  | "noderings_list_dns_zones"
  | "noderings_list_dns_records"
  | "noderings_search_domains"
  | "noderings_check_domains"
  | "noderings_list_tld_prices"
  | "noderings_list_domains"
  | "noderings_get_domain"
  | "noderings_list_domain_events"
  | "noderings_list_domain_contacts"
  | "noderings_get_domain_order"
  | "noderings_get_account"
  | "noderings_create_ssh_key"
  | "noderings_create_virtual_machine"
  | "noderings_power_virtual_machine"
  | "noderings_tag_virtual_machine"
  | "noderings_create_snapshot"
  | "noderings_create_dns_zone"
  | "noderings_upsert_dns_record"
  | "noderings_create_domain_order"
  | "noderings_renew_domain"
  | "noderings_checkout_domain_order"
  | "noderings_set_domain_nameservers"
  | "noderings_set_domain_auto_renew"
  | "noderings_set_domain_transfer_lock"
  | "noderings_set_domain_dnssec"
  | "noderings_reinstall_virtual_machine"
  | "noderings_delete_virtual_machine"
  | "noderings_delete_dns_record"
  | "noderings_delete_ssh_key";

/** Every tool that changes something (needs `mode: "read-write"`), including the destructive ones. */
export const NODERINGS_WRITE_TOOLS: readonly NodeRingsToolName[] = DEFINITIONS.filter((d) => d.kind !== "read").map(
  (d) => d.name as NodeRingsToolName,
);

/** Tools that delete or erase (need `mode: "read-write"` and `allowDestructive: true`). */
export const NODERINGS_DESTRUCTIVE_TOOLS: readonly NodeRingsToolName[] = DEFINITIONS.filter((d) => d.kind === "destructive").map(
  (d) => d.name as NodeRingsToolName,
);

/** A lazy client: created on the first tool call, so importing and building tools reads no environment. */
export function clientGetter(options: NodeRingsToolsOptions): () => NodeRings {
  let client: NodeRings | undefined = options.client;
  return () => {
    client ??= new NodeRings({
      ...(options.token !== undefined ? { token: options.token } : {}),
      ...(options.organizationId !== undefined ? { organizationId: options.organizationId } : {}),
      ...(options.baseURL !== undefined ? { baseURL: options.baseURL } : {}),
      userAgent: `noderings-ai-sdk/${VERSION}`,
    });
    return client;
  };
}

export function buildTool(def: AnyDefinition, resolved: ResolvedOptions, getClient: () => NodeRings, strict: boolean | undefined): Tool {
  return tool({
    description: def.description,
    inputSchema: def.inputSchema,
    ...(strict !== undefined ? { strict } : {}),
    execute: async (input: unknown, { abortSignal }: { abortSignal?: AbortSignal }) => {
      const ctx: ToolContext = { client: getClient, options: resolved, signal: abortSignal };
      try {
        return clean(await def.run(input, ctx));
      } catch (err) {
        if (isAbort(err, abortSignal)) throw err;
        return { error: messageFor(err) };
      }
    },
  });
}

function checkNames(field: string, names: readonly string[] | undefined): void {
  for (const n of names ?? []) {
    if (!BY_NAME.has(n)) throw new TypeError(`@noderings/ai-sdk: unknown tool name in ${field}: ${JSON.stringify(n)}`);
  }
}

/**
 * NodeRings tools for the Vercel AI SDK (`generateText`, `streamText`, `ToolLoopAgent`).
 *
 * Read-only by default. Server-side only: the token never goes to the browser. No environment
 * variable is read and no client is created until the first tool call.
 */
export function nodeRingsTools(options: NodeRingsToolsOptions = {}): ToolSet {
  const resolved = resolveOptions(options);
  checkNames("include", options.include);
  checkNames("exclude", options.exclude);

  const getClient = clientGetter(options);

  const allowed = (kind: string) => kind === "read" || (resolved.mode === "read-write" && (kind === "write" || resolved.allowDestructive));

  for (const n of options.include ?? []) {
    const def = BY_NAME.get(n)!;
    if (!allowed(def.kind)) {
      const need = def.kind === "destructive" ? 'mode: "read-write" and allowDestructive: true' : 'mode: "read-write"';
      throw new TypeError(`@noderings/ai-sdk: ${n} is in include but needs ${need}`);
    }
  }

  const include = options.include ? new Set(options.include) : undefined;
  const exclude = new Set(options.exclude ?? []);
  const tools: ToolSet = {};
  for (const def of DEFINITIONS) {
    if (!allowed(def.kind) || exclude.has(def.name) || (include && !include.has(def.name))) continue;
    tools[def.name] = buildTool(def, resolved, getClient, options.strict);
  }
  return tools;
}
