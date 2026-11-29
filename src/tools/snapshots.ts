import { z } from "zod/v4";
import { defineTool } from "../define.js";
import * as f from "../format.js";
import { dryRun, requireConfirm, scopedVm } from "../safety.js";
import { confirm, id } from "./common.js";

const vmId = id("Virtual machine id, from noderings_list_virtual_machines.");

export const listSnapshots = defineTool({
  name: "noderings_list_snapshots",
  kind: "read",
  description: "List the snapshots of one virtual machine.",
  inputSchema: z.object({ vmId }),
  async run(input, ctx) {
    const max = ctx.options.maxListItems;
    // The API requires pageSize here.
    const res = await ctx.client().snapshot.listSnapshots(input.vmId, { page: 0, pageSize: max }, { signal: ctx.signal });
    const rows = (res.snapshots ?? []).map(f.snapshot);
    return f.capped("snapshots", rows, max, Math.max(res.totalCount ?? rows.length, rows.length));
  },
});

export const createSnapshot = defineTool({
  name: "noderings_create_snapshot",
  kind: "write",
  approvalReason: "Creates a snapshot of a virtual machine's disk.",
  description: "Create a snapshot of a virtual machine's disk. Set confirm=true only after the user agreed.",
  inputSchema: z.object({
    vmId,
    description: z.string().max(200).optional().describe("A note to recognise the snapshot by."),
    confirm,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    await scopedVm(ctx, input.vmId);
    const body = input.description ? { description: input.description } : {};
    if (ctx.options.dryRun) return dryRun(`POST /v1/virtual-machines/${input.vmId}/snapshots`, body);
    const res = await ctx.client().snapshot.createSnapshot(input.vmId, body, { signal: ctx.signal });
    return { snapshot: f.snapshot(res.snapshot ?? {}) };
  },
});
