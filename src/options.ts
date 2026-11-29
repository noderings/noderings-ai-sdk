import type { NodeRings } from "noderings";

/** Options of {@link nodeRingsTools}. Every field is optional. */
export interface NodeRingsToolsOptions {
  /** Service-account token. Defaults to the `NODERINGS_TOKEN` environment variable, read on the first tool call. Server-side only. */
  token?: string;
  /** Organization to act for (`X-Organization-ID`). Defaults to `NODERINGS_ORGANIZATION_ID`, else the token's own organization. */
  organizationId?: string;
  /** API base URL. Defaults to `NODERINGS_BASE_URL`, else `https://api.noderings.com`. */
  baseURL?: string;
  /** Your own `NodeRings` client. When set, `token`, `organizationId` and `baseURL` are ignored. */
  client?: NodeRings;
  /** `"read-only"` (default) returns only tools that read; `"read-write"` adds the tools that change things. */
  mode?: "read-only" | "read-write";
  /** Also return the destructive tools (delete and reinstall). Needs `mode: "read-write"`. Default `false`. */
  allowDestructive?: boolean;
  /** Return only these tools (by name). Unknown names throw. */
  include?: readonly string[];
  /** Leave these tools out (by name). Unknown names throw. */
  exclude?: readonly string[];
  /** Write tools only touch virtual machines that carry this tag; new virtual machines always get it. */
  vmTagScope?: string;
  /** Write tools run their checks and describe the request instead of sending it. Default `false`. */
  dryRun?: boolean;
  /** Most items a list tool returns. Default 50, at most 1000. */
  maxListItems?: number;
  /** Pass `strict: true` to every tool (only for providers that support strict tool schemas). Default unset. */
  strict?: boolean;
  /** How `noderings_create_virtual_machine` with `wait: true` polls. Defaults: every 10 s, for up to 15 minutes. */
  wait?: { interval?: number; timeout?: number };
}

export interface ResolvedOptions {
  mode: "read-only" | "read-write";
  allowDestructive: boolean;
  vmTagScope: string | undefined;
  dryRun: boolean;
  maxListItems: number;
  waitInterval: number;
  waitTimeout: number;
}

/** A tag: letters, digits and `_.:/=+@-`, 1-63 characters, starting with a letter or digit. */
export const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:/=+@-]{0,62}$/;

export function resolveOptions(o: NodeRingsToolsOptions): ResolvedOptions {
  const mode = o.mode ?? "read-only";
  if (mode !== "read-only" && mode !== "read-write") {
    throw new TypeError(`@noderings/ai-sdk: mode must be "read-only" or "read-write", got ${JSON.stringify(mode)}`);
  }
  const allowDestructive = o.allowDestructive ?? false;
  if (allowDestructive && mode !== "read-write") {
    throw new TypeError('@noderings/ai-sdk: allowDestructive needs mode: "read-write"');
  }
  const maxListItems = o.maxListItems ?? 50;
  if (!Number.isInteger(maxListItems) || maxListItems < 1 || maxListItems > 1000) {
    throw new TypeError("@noderings/ai-sdk: maxListItems must be an integer from 1 to 1000");
  }
  let vmTagScope: string | undefined;
  if (o.vmTagScope !== undefined) {
    vmTagScope = o.vmTagScope.trim();
    if (!TAG_PATTERN.test(vmTagScope)) {
      throw new TypeError("@noderings/ai-sdk: vmTagScope must be a single tag such as 'agent-managed'");
    }
  }
  const waitInterval = o.wait?.interval ?? 10_000;
  const waitTimeout = o.wait?.timeout ?? 900_000;
  if (!(waitInterval >= 0) || !(waitTimeout > 0)) {
    throw new TypeError("@noderings/ai-sdk: wait.interval must be >= 0 and wait.timeout > 0");
  }
  return { mode, allowDestructive, vmTagScope, dryRun: o.dryRun ?? false, maxListItems, waitInterval, waitTimeout };
}
