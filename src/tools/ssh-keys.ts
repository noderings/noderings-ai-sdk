import { z } from "zod/v4";
import { defineTool } from "../define.js";
import { RefusedError } from "../errors.js";
import * as f from "../format.js";
import { dryRun, looksLikePrivateKey, requireConfirm } from "../safety.js";
import { collect, confirm, confirmExplicit, id } from "./common.js";

const PUBLIC_KEY = /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-[a-z0-9-]+) [A-Za-z0-9+/=]+( .*)?$/;

export const listSshKeys = defineTool({
  name: "noderings_list_ssh_keys",
  kind: "read",
  description:
    "List the SSH public keys saved in the NodeRings organization (id, name, type, fingerprint). Use the ids as sshKeyIds when creating a virtual machine. The public key body is not returned.",
  inputSchema: z.object({}),
  async run(_input, ctx) {
    const max = ctx.options.maxListItems;
    const { items, total } = await collect(ctx.client().sshKey.listSshKeysAll({}, { signal: ctx.signal }), max);
    return f.capped("sshKeys", items.map(f.sshKey), max, total);
  },
});

export const createSshKey = defineTool({
  name: "noderings_create_ssh_key",
  kind: "write",
  approvalReason: "Saves an SSH public key to the NodeRings organization.",
  description:
    "Save an SSH PUBLIC key (one line starting with ssh-ed25519, ssh-rsa or ecdsa-sha2-) to the organization so new virtual machines can use it. Never pass a private key. Set confirm=true only after the user agreed.",
  inputSchema: z.object({
    name: z.string().min(1).max(64).describe("A name for the key, for example 'laptop'."),
    publicKey: z.string().max(16_384).regex(PUBLIC_KEY).describe("The one-line public key, for example 'ssh-ed25519 AAAA... user@host'."),
    confirm,
  }),
  async run(input, ctx) {
    // Checked again here (the schema already requires a public key line) so a private key is never sent.
    if (looksLikePrivateKey(input.publicKey)) {
      throw new RefusedError("That is a PRIVATE key. Never share it. Ask the user for the public key (the .pub file) instead.");
    }
    requireConfirm(input.confirm);
    const body = { name: input.name.trim(), publicKey: input.publicKey.trim() };
    if (ctx.options.dryRun) return dryRun("POST /v1/ssh-keys", { name: body.name, publicKey: "(public key)" });
    const res = await ctx.client().sshKey.createSshKey(body, { signal: ctx.signal });
    return { sshKey: f.sshKey(res.sshKey ?? {}) };
  },
});

export const deleteSshKey = defineTool({
  name: "noderings_delete_ssh_key",
  kind: "destructive",
  approvalReason: "Removes a saved SSH public key from the organization.",
  description:
    "DESTRUCTIVE: remove a saved SSH public key from the organization. Existing VMs keep working; new VMs can no longer use it. Set confirm=true only after the user explicitly asked.",
  inputSchema: z.object({ sshKeyId: id("Id of the key, from noderings_list_ssh_keys."), confirm: confirmExplicit }),
  async run(input, ctx) {
    requireConfirm(input.confirm, true);
    if (ctx.options.dryRun) return dryRun(`DELETE /v1/ssh-keys/${input.sshKeyId}`);
    await ctx.client().sshKey.deleteSshKey(input.sshKeyId, { signal: ctx.signal });
    return { deleted: true, sshKeyId: input.sshKeyId };
  },
});
