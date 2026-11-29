// The tools against the real NodeRings API: `NODERINGS_TOKEN=... npm run test:live`.
// They create a throwaway SSH key and DNS zone (noderings-ai-sdk-<random>.com, with an A record on
// 203.0.113.x) and delete them again. The virtual machine test is billed and runs only with
// NODERINGS_TEST_BILLED=1 plus NODERINGS_TEST_PLAN_ID and NODERINGS_TEST_REGION_ID.
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { NodeRings } from "noderings";
import { describe, expect, it } from "vitest";
import { nodeRingsTools } from "../../src/index.js";
import { run } from "../fake-api.js";

const token = process.env.NODERINGS_TOKEN;
const live = describe.skipIf(!token);
const suffix = () => randomUUID().slice(0, 8);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sshPublicKey(): string {
  const { publicKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const part = (b: Buffer) => Buffer.concat([Buffer.from([0, 0, 0, b.length]), b]);
  return `ssh-ed25519 ${Buffer.concat([part(Buffer.from("ssh-ed25519")), part(raw)]).toString("base64")} noderings-ai-sdk-test`;
}

async function ignore(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch {
    /* cleanup */
  }
}

live("live API", () => {
  const tools = () => nodeRingsTools({ mode: "read-write", allowDestructive: true, baseURL: process.env.NODERINGS_BASE_URL });

  it("every read tool works and ids are UUIDs", async () => {
    const t = tools();
    const account = await run(t, "noderings_get_account", {});
    expect(account.error).toBeUndefined();
    expect(account.organization.id).toMatch(UUID);

    const search = await run(t, "noderings_search_plans", { query: "1 vcpu", limit: 3 });
    expect(search.error).toBeUndefined();
    expect(search.plans.length).toBeGreaterThan(0);
    const p = search.plans[0];
    expect(p.planId).toMatch(UUID);
    expect(p.regionId).toMatch(UUID);

    const plan = await run(t, "noderings_get_plan", { planId: p.planId });
    expect(plan.plan.planCode).toBe(p.planCode);
    expect((await run(t, "noderings_list_locations", {})).locations.length).toBeGreaterThan(0);
    const providers = await run(t, "noderings_compare_providers", {
      planCode: p.planCode,
      country: p.country,
      city: p.city,
      sort: "cheapest",
    });
    expect(providers.error).toBeUndefined();
    const distros = await run(t, "noderings_list_distros", {});
    expect(distros.distros.some((d: { distro: string }) => /^DISTRO_/.test(d.distro))).toBe(true);

    for (const name of ["noderings_list_ssh_keys", "noderings_list_virtual_machines", "noderings_list_dns_zones"]) {
      expect((await run(t, name, {})).error, name).toBeUndefined();
    }
    const vms = await run(t, "noderings_list_virtual_machines", { limit: 1 });
    if (vms.virtualMachines[0]) {
      const id = vms.virtualMachines[0].id;
      expect(id).toMatch(UUID);
      expect((await run(t, "noderings_get_virtual_machine", { vmId: id })).error).toBeUndefined();
      expect((await run(t, "noderings_list_snapshots", { vmId: id })).error).toBeUndefined();
    }
    const missing = await run(t, "noderings_get_virtual_machine", { vmId: randomUUID() });
    expect(missing.error).toMatch(/Not found|lacks permission/);
  });

  it("SSH key: create, list, refuse without confirm, delete", async () => {
    const t = tools();
    const name = `noderings-ai-sdk-${suffix()}`;
    const created = await run(t, "noderings_create_ssh_key", { name, publicKey: sshPublicKey(), confirm: true });
    expect(created.error).toBeUndefined();
    const id = created.sshKey.id;
    expect(id).toMatch(UUID);
    try {
      const listed = await run(t, "noderings_list_ssh_keys", {});
      expect(listed.sshKeys.some((k: { id: string }) => k.id === id) || listed.truncated).toBe(true);
      expect((await run(t, "noderings_delete_ssh_key", { sshKeyId: id, confirm: false })).error).toMatch(/confirm/);
      expect(await run(t, "noderings_delete_ssh_key", { sshKeyId: id, confirm: true })).toEqual({ deleted: true, sshKeyId: id });
    } finally {
      await ignore(() => new NodeRings().sshKey.deleteSshKey(id));
    }
  });

  it("DNS zone with an A record", async () => {
    const t = tools();
    const zone = await run(t, "noderings_create_dns_zone", { name: `noderings-ai-sdk-${suffix()}.com`, confirm: true });
    expect(zone.error).toBeUndefined();
    const zoneId = zone.zone.id;
    expect(zoneId).toMatch(UUID);
    try {
      const ip = `203.0.113.${1 + Math.floor(Math.random() * 250)}`;
      const rec = { zoneId, name: "www", type: "A", ttl: 300, values: [ip], confirm: true };
      const up = await run(t, "noderings_upsert_dns_record", rec);
      expect(up.error).toBeUndefined();
      // A second create without allowOverwrite is refused; with it, it replaces.
      expect((await run(t, "noderings_upsert_dns_record", rec)).error).toMatch(/already exists/);
      expect((await run(t, "noderings_upsert_dns_record", { ...rec, ttl: 60, allowOverwrite: true })).error).toBeUndefined();
      const listed = await run(t, "noderings_list_dns_records", { zoneId, name: "www", type: "A" });
      expect(listed.records.some((r: { values: string[] }) => r.values.includes(ip))).toBe(true);
      expect((await run(t, "noderings_delete_dns_record", { zoneId, name: "www", type: "A", confirm: true })).deleted).toBe(true);
    } finally {
      await ignore(() => new NodeRings().dnsZone.deleteDnsZone(zoneId, { force: true }));
    }
  });

  const billed = process.env.NODERINGS_TEST_BILLED === "1" && process.env.NODERINGS_TEST_PLAN_ID && process.env.NODERINGS_TEST_REGION_ID;
  it.skipIf(!billed)("virtual machine lifecycle (billed)", async () => {
    const t = nodeRingsTools({
      mode: "read-write",
      allowDestructive: true,
      vmTagScope: "noderings-ai-sdk-test",
      wait: { interval: 5_000 },
    });
    const c = new NodeRings();
    const key = await run(t, "noderings_create_ssh_key", {
      name: `noderings-ai-sdk-vm-${suffix()}`,
      publicKey: sshPublicKey(),
      confirm: true,
    });
    const hostname = `noderings-ai-sdk-${suffix()}`;
    let vmId = "";
    try {
      const created = await run(t, "noderings_create_virtual_machine", {
        hostname,
        planId: process.env.NODERINGS_TEST_PLAN_ID,
        regionId: process.env.NODERINGS_TEST_REGION_ID,
        distro: "DISTRO_UBUNTU_24_04",
        sshKeyIds: [key.sshKey.id],
        wait: true,
        confirm: true,
      });
      expect(created.error).toBeUndefined();
      vmId = created.virtualMachine.id;
      expect(created.virtualMachine.status).toBe("started");
      expect(created.virtualMachine.tags).toContain("noderings-ai-sdk-test");
      expect((await run(t, "noderings_tag_virtual_machine", { vmId, add: ["extra"], confirm: true })).error).toBeUndefined();
      expect((await run(t, "noderings_delete_virtual_machine", { vmId, confirm: true, confirmHostname: "wrong" })).error).toMatch(
        /confirmHostname/,
      );
      expect((await run(t, "noderings_delete_virtual_machine", { vmId, confirm: true, confirmHostname: hostname })).deleted).toBe(true);
      vmId = "";
    } finally {
      if (vmId) await ignore(() => c.virtualMachine.deleteVirtualMachine(vmId));
      await ignore(() => c.sshKey.deleteSshKey(key.sshKey.id));
    }
  });
});
