import { z } from "zod/v4";
import { defineTool } from "../define.js";
import { RefusedError } from "../errors.js";
import * as f from "../format.js";
import { TAG_PATTERN } from "../options.js";
import { dryRun, requireConfirm, requireHostname, scopedVm } from "../safety.js";
import { collect, confirm, confirmExplicit, distroField, id, sshKeyIdsField } from "./common.js";

const STATUS = {
  started: "OPERATION_STATUS_STARTED",
  stopped: "OPERATION_STATUS_STOPPED",
  created: "OPERATION_STATUS_CREATED",
  reinstalling: "OPERATION_STATUS_REINSTALLING",
} as const;

const tagField = z.string().regex(TAG_PATTERN).describe("A tag: letters, digits and _.:/=+@-, up to 63 characters.");
const vmId = id("Virtual machine id, from noderings_list_virtual_machines.");

export const listVirtualMachines = defineTool({
  name: "noderings_list_virtual_machines",
  kind: "read",
  description:
    "List the organization's virtual machines with id, hostname, status, provider, city, plan, IPv4, IPv6 and tags. Optionally filter by status or by a tag.",
  inputSchema: z.object({
    status: z.enum(["started", "stopped", "created", "reinstalling"]).optional().describe("Only virtual machines in this state."),
    tag: z.string().min(1).optional().describe("Only virtual machines that carry this tag."),
    limit: z.number().int().min(1).max(200).optional().describe("Most virtual machines to return (default 50)."),
  }),
  async run(input, ctx) {
    const limit = Math.min(input.limit ?? 50, ctx.options.maxListItems);
    const iter = ctx
      .client()
      .virtualMachine.listVirtualMachinesAll(input.status ? { filterOperationStatus: STATUS[input.status] } : {}, { signal: ctx.signal });
    const tag = input.tag;
    const { items, total } = await collect(iter, limit, tag ? (vm) => (vm.tags ?? []).includes(tag) : undefined);
    return f.capped(
      "virtualMachines",
      items.map((vm) => f.virtualMachine(vm)),
      limit,
      total,
    );
  },
});

export const getVirtualMachine = defineTool({
  name: "noderings_get_virtual_machine",
  kind: "read",
  description:
    "Get one virtual machine by id, including status, IPv4 and IPv6 when allocated, specs, tags and backup status. A VM that is still provisioning can have empty addresses; call again later.",
  inputSchema: z.object({ vmId }),
  async run(input, ctx) {
    const vm = await ctx.client().virtualMachine.getVirtualMachine(input.vmId, { signal: ctx.signal });
    return { virtualMachine: f.virtualMachine(vm, true) };
  },
});

export const createVirtualMachine = defineTool({
  name: "noderings_create_virtual_machine",
  kind: "write",
  approvalReason: "Orders a new virtual machine. This spends money.",
  description:
    "Order a new virtual machine on NodeRings. THIS SPENDS MONEY: tell the user the plan, provider, location and price from noderings_search_plans first and set confirm=true only after they agree. Needs hostname, planId, regionId, distro (from noderings_list_distros) and at least one sshKeyIds entry; passwords are not supported. Usage-billed plans need prepaid credit; if credit is short the error states the minimum. With wait=true, waits up to 15 minutes for the VM to start and returns its IP addresses. Users connect with their own private key, usually as root@<ipv4> on standard images.",
  inputSchema: z.object({
    hostname: z
      .string()
      .regex(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i)
      .describe("Hostname: letters, digits and hyphens, up to 63 characters, for example web-1."),
    planId: id("Plan id from noderings_search_plans."),
    regionId: id("Region id from the same noderings_search_plans result (or noderings_get_plan)."),
    distro: distroField,
    sshKeyIds: sshKeyIdsField,
    tags: z.array(tagField).max(20).optional().describe("Labels for the new virtual machine."),
    cloudInitUserDataId: id("Optional id of a cloud-init profile saved in the NodeRings console.").optional(),
    wait: z.boolean().optional().describe("Wait (up to 15 minutes) until the VM has started and return its addresses. Default false."),
    confirm,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    const tags = [...new Set([...(input.tags ?? []), ...(ctx.options.vmTagScope ? [ctx.options.vmTagScope] : [])])];
    const body = {
      hostname: input.hostname,
      planId: input.planId,
      regionId: input.regionId,
      distro: input.distro,
      sshKeyIds: input.sshKeyIds,
      ...(tags.length ? { tags } : {}),
      ...(input.cloudInitUserDataId ? { cloudInitUserDataId: input.cloudInitUserDataId } : {}),
    };
    if (ctx.options.dryRun) return dryRun("POST /v1/virtual-machines", body);
    const client = ctx.client();
    const res = await client.virtualMachine.createVirtualMachine(body, { signal: ctx.signal });
    let vm = res.virtualMachine ?? {};
    if (input.wait && vm.id) {
      vm = await client.waitForVirtualMachineStatus(vm.id, "OPERATION_STATUS_STARTED", {
        interval: ctx.options.waitInterval,
        timeout: ctx.options.waitTimeout,
        signal: ctx.signal,
      });
    }
    return {
      virtualMachine: f.virtualMachine(vm, true),
      next: vm.ipv4
        ? `Connect with the user's own private key: ssh root@${vm.ipv4} (standard images).`
        : "Provisioning. Call noderings_get_virtual_machine in a minute for the IP addresses.",
    };
  },
});

export const powerVirtualMachine = defineTool({
  name: "noderings_power_virtual_machine",
  kind: "write",
  approvalReason: "Starts, stops or restarts a virtual machine.",
  description:
    "Start, stop or restart a virtual machine. Stopping interrupts whatever runs on it. Set confirm=true only after the user agreed.",
  inputSchema: z.object({
    vmId,
    action: z.enum(["start", "stop", "restart"]).describe("What to do."),
    confirm,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    await scopedVm(ctx, input.vmId);
    if (ctx.options.dryRun) return dryRun(`POST /v1/virtual-machines/${input.vmId}:${input.action}`);
    const api = ctx.client().virtualMachine;
    const opts = { signal: ctx.signal };
    const vm =
      input.action === "start"
        ? await api.startVirtualMachine(input.vmId, {}, opts)
        : input.action === "stop"
          ? await api.stopVirtualMachine(input.vmId, {}, opts)
          : await api.restartVirtualMachine(input.vmId, {}, opts);
    return { virtualMachine: f.virtualMachine(vm) };
  },
});

export const tagVirtualMachine = defineTool({
  name: "noderings_tag_virtual_machine",
  kind: "write",
  approvalReason: "Changes the tags of a virtual machine.",
  description:
    "Add or remove tags on a virtual machine. Tags are labels only and do not change the server. Set confirm=true only after the user agreed.",
  inputSchema: z.object({
    vmId,
    add: z.array(tagField).max(20).optional().describe("Tags to add."),
    remove: z.array(z.string().min(1)).max(20).optional().describe("Tags to remove."),
    confirm,
  }),
  async run(input, ctx) {
    const add = input.add ?? [];
    const remove = input.remove ?? [];
    if (!add.length && !remove.length) throw new RefusedError("Nothing to do: pass tags in add or remove.");
    const scope = ctx.options.vmTagScope;
    if (scope && remove.includes(scope))
      throw new RefusedError(`The tag '${scope}' marks the virtual machines these tools manage; it cannot be removed.`);
    requireConfirm(input.confirm);
    await scopedVm(ctx, input.vmId);
    const body = { ...(add.length ? { addTags: add } : {}), ...(remove.length ? { removeTags: remove } : {}) };
    if (ctx.options.dryRun) return dryRun(`PATCH /v1/virtual-machines/${input.vmId}`, body);
    const vm = await ctx.client().virtualMachine.updateVirtualMachine(input.vmId, body, { signal: ctx.signal });
    return { virtualMachine: f.virtualMachine(vm) };
  },
});

export const reinstallVirtualMachine = defineTool({
  name: "noderings_reinstall_virtual_machine",
  kind: "destructive",
  approvalReason: "Reinstalls a virtual machine. Every file on its disk is erased.",
  description:
    "DESTRUCTIVE: reinstall a virtual machine with a new operating system. Every file on its disk is erased. Requires confirm=true and confirmHostname equal to the VM's current hostname, both only after the user explicitly asked for this.",
  inputSchema: z.object({
    vmId,
    distro: distroField,
    sshKeyIds: sshKeyIdsField,
    confirm: confirmExplicit,
    confirmHostname: z.string().describe("The virtual machine's current hostname, as confirmed by the user."),
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm, true);
    const vm = await scopedVm(ctx, input.vmId);
    requireHostname(vm, input.confirmHostname);
    const body = { distro: input.distro, sshKeyIds: input.sshKeyIds, ...(vm.hostname ? { hostname: vm.hostname } : {}) };
    if (ctx.options.dryRun) return dryRun(`POST /v1/virtual-machines/${input.vmId}:reinstall`, body);
    const out = await ctx.client().virtualMachine.reinstallVirtualMachine(input.vmId, body, { signal: ctx.signal });
    return { virtualMachine: f.virtualMachine(out) };
  },
});

export const deleteVirtualMachine = defineTool({
  name: "noderings_delete_virtual_machine",
  kind: "destructive",
  approvalReason: "Permanently deletes a virtual machine with its snapshots and backups.",
  description:
    "DESTRUCTIVE AND PERMANENT: delete a virtual machine with its snapshots and backups and release its IP addresses. If it is the last VM on its subscription, the subscription is cancelled and a final usage charge is recorded. Requires confirm=true and confirmHostname equal to the VM's hostname, both only after the user explicitly asked to delete this VM.",
  inputSchema: z.object({
    vmId,
    confirm: confirmExplicit,
    confirmHostname: z.string().describe("The virtual machine's current hostname, as confirmed by the user."),
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm, true);
    const vm = await scopedVm(ctx, input.vmId);
    requireHostname(vm, input.confirmHostname);
    if (ctx.options.dryRun) return dryRun(`DELETE /v1/virtual-machines/${input.vmId}`);
    await ctx.client().virtualMachine.deleteVirtualMachine(input.vmId, { signal: ctx.signal });
    return { deleted: true, vmId: input.vmId, hostname: vm.hostname };
  },
});
