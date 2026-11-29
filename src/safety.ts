import type { VirtualMachine } from "noderings";
import type { ToolContext } from "./define.js";
import { RefusedError } from "./errors.js";

/** True when `text` looks like a private key in any common format. */
export function looksLikePrivateKey(text: string): boolean {
  const upper = text.toUpperCase();
  return upper.includes("PRIVATE KEY") || upper.includes("PUTTY-USER-KEY-FILE");
}

/** Throws unless the model sent `confirm: true`. Runs before any request. */
export function requireConfirm(confirm: boolean | undefined, explicit = false): void {
  if (confirm === true) return;
  throw new RefusedError(
    explicit
      ? "confirm is not true. This change cannot be undone: ask the user to confirm explicitly, then call again with confirm=true."
      : "confirm is not true. Describe the change to the user, ask them, and call again with confirm=true only after they agree.",
  );
}

/** Reads the VM and enforces the tag scope. Every VM write calls this before sending anything. */
export async function scopedVm(ctx: ToolContext, vmId: string): Promise<VirtualMachine> {
  const vm = await ctx.client().virtualMachine.getVirtualMachine(vmId, { signal: ctx.signal });
  const scope = ctx.options.vmTagScope;
  if (scope && !(vm.tags ?? []).includes(scope)) {
    throw new RefusedError(`This virtual machine does not carry the tag '${scope}', so these tools may not change it.`);
  }
  return vm;
}

/** Throws unless `given` equals the VM's current hostname (case-insensitive). */
export function requireHostname(vm: VirtualMachine, given: string): void {
  const actual = (vm.hostname ?? "").trim().toLowerCase();
  if (!actual || actual !== given.trim().toLowerCase()) {
    throw new RefusedError(
      "confirmHostname does not match the virtual machine's current hostname. Read it with noderings_get_virtual_machine, show it to the user and ask them to confirm.",
    );
  }
}

/** The result of a write in dry-run mode. */
export function dryRun(wouldCall: string, body?: unknown): Record<string, unknown> {
  return body === undefined ? { dryRun: true, wouldCall } : { dryRun: true, wouldCall, body };
}
