import { asSchema } from "ai";
import { describe, expect, it } from "vitest";
import { NODERINGS_DESTRUCTIVE_TOOLS, NODERINGS_WRITE_TOOLS, nodeRingsTools } from "../src/index.js";
import { DEFINITIONS } from "../src/registry.js";
import { DOMAIN, fakeApi, KEY_ID, ORDER_ID, OTHER_VM_ID, PLAN_ID, REGION_ID, run, VM_ID, vm, ZONE_ID } from "./fake-api.js";

const create = {
  hostname: "web-2",
  planId: PLAN_ID,
  regionId: REGION_ID,
  distro: "DISTRO_UBUNTU_24_04",
  sshKeyIds: [KEY_ID],
};

/** A valid call for every write tool, with confirm=true. */
const WRITE_CALLS: Record<string, Record<string, unknown>> = {
  noderings_create_ssh_key: { name: "k", publicKey: "ssh-ed25519 AAAAC3Nza user@host" },
  noderings_create_virtual_machine: create,
  noderings_power_virtual_machine: { vmId: VM_ID, action: "stop" },
  noderings_tag_virtual_machine: { vmId: VM_ID, add: ["web"] },
  noderings_create_snapshot: { vmId: VM_ID },
  noderings_create_dns_zone: { name: "example.com" },
  noderings_upsert_dns_record: { zoneId: ZONE_ID, name: "www", type: "A", values: ["203.0.113.10"] },
  noderings_reinstall_virtual_machine: { vmId: VM_ID, distro: "DISTRO_DEBIAN_12", sshKeyIds: [KEY_ID], confirmHostname: "web-1" },
  noderings_delete_virtual_machine: { vmId: VM_ID, confirmHostname: "web-1" },
  noderings_delete_dns_record: { zoneId: ZONE_ID, name: "www", type: "A" },
  noderings_delete_ssh_key: { sshKeyId: KEY_ID },
  noderings_create_domain_order: { names: [DOMAIN], years: 1 },
  noderings_renew_domain: { name: DOMAIN, years: 2 },
  noderings_checkout_domain_order: { orderId: ORDER_ID, acceptTermsVersion: "2026-12-01", mitConsent: false, expectedTotal: "12.10" },
  noderings_set_domain_nameservers: { name: DOMAIN, nameservers: ["ns1.example.net", "ns2.example.net"] },
  noderings_set_domain_auto_renew: { name: DOMAIN, autoRenew: true, mitConsent: true },
  noderings_set_domain_transfer_lock: { name: DOMAIN, locked: true },
  noderings_set_domain_dnssec: { name: DOMAIN, mode: "managed" },
};

describe("tool selection", () => {
  it("read-only by default", () => {
    const names = Object.keys(fakeApi().tools());
    expect(names).toHaveLength(20);
    for (const w of NODERINGS_WRITE_TOOLS) expect(names).not.toContain(w);
  });

  it("read-write adds writes but not destructive tools", () => {
    const names = Object.keys(fakeApi().tools({ mode: "read-write" }));
    expect(names).toHaveLength(34);
    for (const d of NODERINGS_DESTRUCTIVE_TOOLS) expect(names).not.toContain(d);
  });

  it("destructive tools need read-write and allowDestructive", () => {
    expect(Object.keys(fakeApi().tools({ mode: "read-write", allowDestructive: true }))).toHaveLength(38);
    expect(() => nodeRingsTools({ allowDestructive: true })).toThrow(/allowDestructive needs mode/);
  });

  it("include and exclude", () => {
    const api = fakeApi();
    expect(Object.keys(api.tools({ include: ["noderings_search_plans", "noderings_get_plan"] }))).toEqual([
      "noderings_search_plans",
      "noderings_get_plan",
    ]);
    const names = Object.keys(api.tools({ exclude: ["noderings_search_plans"] }));
    expect(names).toHaveLength(19);
    expect(names).not.toContain("noderings_search_plans");
  });

  it("unknown names and include of a disallowed tool throw at construction", () => {
    expect(() => nodeRingsTools({ include: ["noderings_nope"] })).toThrow(/unknown tool name in include/);
    expect(() => nodeRingsTools({ exclude: ["nope"] })).toThrow(/unknown tool name in exclude/);
    expect(() => nodeRingsTools({ include: ["noderings_create_virtual_machine"] })).toThrow(/needs mode: "read-write"/);
    expect(() => nodeRingsTools({ mode: "read-write", include: ["noderings_delete_virtual_machine"] })).toThrow(/allowDestructive: true/);
  });

  it("validates options", () => {
    // @ts-expect-error -- invalid on purpose
    expect(() => nodeRingsTools({ mode: "admin" })).toThrow(/mode must be/);
    expect(() => nodeRingsTools({ maxListItems: 0 })).toThrow(/maxListItems/);
    expect(() => nodeRingsTools({ maxListItems: 1.5 })).toThrow(/maxListItems/);
    expect(() => nodeRingsTools({ vmTagScope: "two words" })).toThrow(/vmTagScope/);
    expect(() => nodeRingsTools({ wait: { timeout: 0 } })).toThrow(/wait/);
  });
});

describe("confirm", () => {
  it.each(Object.keys(WRITE_CALLS))("%s with confirm=false makes zero requests", async (name) => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write", allowDestructive: true }), name, { ...WRITE_CALLS[name], confirm: false });
    expect(out.error).toMatch(/^NodeRings error: confirm is not true/);
    expect(api.requests).toHaveLength(0);
  });

  it("destructive tools ask for explicit confirmation", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write", allowDestructive: true }), "noderings_delete_ssh_key", { sshKeyId: KEY_ID });
    expect(out.error).toMatch(/cannot be undone/);
  });

  it.each(["noderings_delete_virtual_machine", "noderings_reinstall_virtual_machine"])(
    "%s with a wrong confirmHostname sends no write",
    async (name) => {
      const api = fakeApi();
      const out = await run(api.tools({ mode: "read-write", allowDestructive: true }), name, {
        ...WRITE_CALLS[name],
        confirm: true,
        confirmHostname: "web-2",
      });
      expect(out.error).toMatch(/confirmHostname does not match/);
      expect(api.requests.map((r) => r.method)).toEqual(["GET"]);
    },
  );

  it("a VM without a hostname never matches", async () => {
    const api = fakeApi();
    api.on(`GET /v1/virtual-machines/${VM_ID}`, () => vm({ hostname: "" }));
    const out = await run(api.tools({ mode: "read-write", allowDestructive: true }), "noderings_delete_virtual_machine", {
      vmId: VM_ID,
      confirm: true,
      confirmHostname: "",
    });
    expect(out.error).toMatch(/confirmHostname/);
    expect(api.writes()).toHaveLength(0);
  });
});

describe("tag scope", () => {
  const scoped = (api: ReturnType<typeof fakeApi>) =>
    api.tools({ mode: "read-write", allowDestructive: true, vmTagScope: "agent-managed" });

  it.each([
    "noderings_power_virtual_machine",
    "noderings_tag_virtual_machine",
    "noderings_create_snapshot",
    "noderings_reinstall_virtual_machine",
    "noderings_delete_virtual_machine",
  ])("%s refuses a VM without the tag", async (name) => {
    const api = fakeApi();
    api.on(`GET /v1/virtual-machines/${OTHER_VM_ID}`, () => vm({ id: OTHER_VM_ID, tags: ["prod"] }));
    const out = await run(scoped(api), name, { ...WRITE_CALLS[name], vmId: OTHER_VM_ID, confirm: true });
    expect(out.error).toMatch(/does not carry the tag 'agent-managed'/);
    expect(api.writes()).toHaveLength(0);
  });

  it("a VM with the tag is allowed", async () => {
    const api = fakeApi();
    const out = await run(scoped(api), "noderings_power_virtual_machine", { vmId: VM_ID, action: "stop", confirm: true });
    expect(out.error).toBeUndefined();
    expect(api.writes()).toHaveLength(1);
  });

  it("the scope tag cannot be removed", async () => {
    const api = fakeApi();
    const out = await run(scoped(api), "noderings_tag_virtual_machine", { vmId: VM_ID, remove: ["agent-managed"], confirm: true });
    expect(out.error).toMatch(/cannot be removed/);
    expect(api.requests).toHaveLength(0);
  });

  it("tagging with nothing to do is refused", async () => {
    const api = fakeApi();
    const out = await run(scoped(api), "noderings_tag_virtual_machine", { vmId: VM_ID, confirm: true });
    expect(out.error).toMatch(/Nothing to do/);
  });
});

describe("dry run", () => {
  it.each(Object.keys(WRITE_CALLS))("%s describes the call and sends no write", async (name) => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write", allowDestructive: true, dryRun: true, vmTagScope: "agent-managed" }), name, {
      ...WRITE_CALLS[name],
      confirm: true,
    });
    expect(out.dryRun).toBe(true);
    expect(out.wouldCall).toMatch(/^(POST|PUT|PATCH|DELETE) \/v1\//);
    expect(api.writes()).toHaveLength(0);
  });

  it("shows the create body with the scope tag and hides the public key", async () => {
    const api = fakeApi();
    const tools = api.tools({ mode: "read-write", dryRun: true, vmTagScope: "agent-managed" });
    expect(await run(tools, "noderings_create_virtual_machine", { ...create, confirm: true })).toEqual({
      dryRun: true,
      wouldCall: "POST /v1/virtual-machines",
      body: { ...create, tags: ["agent-managed"] },
    });
    const key = await run(tools, "noderings_create_ssh_key", { ...WRITE_CALLS.noderings_create_ssh_key, confirm: true });
    expect(key.body).toEqual({ name: "k", publicKey: "(public key)" });
  });
});

describe("secrets", () => {
  // Built from parts so secret scanners do not flag a fake key.
  const PRIVATE = ["-----BEGIN OPENSSH", "PRIVATE KEY-----\nAAAA\n-----END OPENSSH", "PRIVATE KEY-----"].join(" ");

  it("the create_ssh_key schema rejects a private key", () => {
    const schema = DEFINITIONS.find((d) => d.name === "noderings_create_ssh_key")!.inputSchema;
    expect(schema.safeParse({ name: "k", publicKey: PRIVATE, confirm: true }).success).toBe(false);
    expect(schema.safeParse({ name: "k", publicKey: "ssh-ed25519 AAAA PRIVATE KEY", confirm: true }).success).toBe(true);
  });

  it("execute refuses anything containing PRIVATE KEY, with zero requests", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write" }), "noderings_create_ssh_key", {
      name: "k",
      publicKey: "ssh-ed25519 AAAA PRIVATE KEY",
      confirm: true,
    });
    expect(out.error).toMatch(/PRIVATE key/);
    expect(out.error).not.toContain("AAAA");
    expect(api.requests).toHaveLength(0);
  });

  it("no tool takes a password, private key or user data", async () => {
    for (const d of DEFINITIONS) {
      const props = Object.keys(((await asSchema(d.inputSchema).jsonSchema) as { properties: object }).properties);
      for (const p of props) expect(p).not.toMatch(/password|privateKey|^userData$|token/i);
    }
  });
});

describe("DNS overwrite", () => {
  it("allowOverwrite=false refuses an existing record and sends no PUT", async () => {
    const api = fakeApi();
    api.on(`GET /v1/dns/zones/${ZONE_ID}/records`, () => ({ records: [{ name: "WWW", type: "A", ttl: 300, rdata: ["203.0.113.9"] }] }));
    const out = await run(api.tools({ mode: "read-write" }), "noderings_upsert_dns_record", {
      ...WRITE_CALLS.noderings_upsert_dns_record,
      confirm: true,
    });
    expect(out.error).toMatch(/already exists/);
    expect(api.writes()).toHaveLength(0);
  });
});
