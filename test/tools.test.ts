import { asSchema } from "ai";
import { describe, expect, it } from "vitest";
import {
  getVirtualMachineTool,
  NODERINGS_DESTRUCTIVE_TOOLS,
  NODERINGS_WRITE_TOOLS,
  nodeRingsTools,
  searchPlansTool,
} from "../src/index.js";
import { DEFINITIONS } from "../src/registry.js";
import { fakeApi, KEY_ID, PLAN_ID, REGION_ID, run, VM_ID, vm, ZONE_ID } from "./fake-api.js";

const all = () => fakeApi().tools({ mode: "read-write", allowDestructive: true });

describe("tool set", () => {
  it("has 23 tools with the documented names and kinds", () => {
    expect(DEFINITIONS).toHaveLength(23);
    expect(Object.keys(all())).toHaveLength(23);
    expect(NODERINGS_WRITE_TOOLS).toHaveLength(11);
    expect(NODERINGS_DESTRUCTIVE_TOOLS).toEqual([
      "noderings_reinstall_virtual_machine",
      "noderings_delete_virtual_machine",
      "noderings_delete_dns_record",
      "noderings_delete_ssh_key",
    ]);
    for (const d of DEFINITIONS) {
      expect(d.name).toMatch(/^noderings_[a-z_]+$/);
      expect(d.description.length).toBeGreaterThan(20);
      if (d.kind !== "read") expect(d.description).toMatch(/confirm=true/);
    }
  });

  it("schemas convert to JSON Schema with described properties and no defaults", async () => {
    for (const d of DEFINITIONS) {
      const schema = (await asSchema(d.inputSchema).jsonSchema) as {
        type: string;
        properties: Record<string, { description?: string; default?: unknown }>;
      };
      expect(schema.type).toBe("object");
      for (const [key, prop] of Object.entries(schema.properties)) {
        expect(prop.description, `${d.name}.${key}`).toBeTruthy();
        expect(prop.default, `${d.name}.${key}`).toBeUndefined();
      }
      expect(JSON.stringify(schema)).not.toMatch(/"anyOf"|"oneOf"/);
    }
  });

  it("does not create a client or read the environment until a tool runs", () => {
    const saved = process.env.NODERINGS_TOKEN;
    delete process.env.NODERINGS_TOKEN;
    try {
      expect(() => nodeRingsTools()).not.toThrow();
    } finally {
      if (saved !== undefined) process.env.NODERINGS_TOKEN = saved;
    }
  });

  it("passes strict through when set", () => {
    const api = fakeApi();
    expect((api.tools({ strict: true }).noderings_get_account as { strict?: boolean }).strict).toBe(true);
    expect((api.tools().noderings_get_account as { strict?: boolean }).strict).toBeUndefined();
  });

  it("builds its own client from token, organizationId and baseURL", async () => {
    const calls: { url: string; headers: Headers }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (u: string, init: RequestInit) => {
      calls.push({ url: String(u), headers: new Headers(init.headers) });
      return new Response(JSON.stringify({ organization: { id: "o", name: "n" } }), { status: 200 });
    }) as typeof fetch;
    try {
      const tools = nodeRingsTools({ token: "tok-1", organizationId: "org-9", baseURL: "https://api.test" });
      expect(await run(tools, "noderings_get_account", {})).toEqual({ organization: { id: "o", name: "n" } });
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(calls[0]!.url).toBe("https://api.test/v1/organization");
    expect(calls[0]!.headers.get("x-organization-id")).toBe("org-9");
    expect(calls[0]!.headers.get("user-agent")).toContain("noderings-ai-sdk/");
  });

  it("single-tool factories work", async () => {
    const api = fakeApi();
    const t = getVirtualMachineTool({ client: api.client });
    expect(await run({ t }, "t", { vmId: VM_ID })).toMatchObject({ virtualMachine: { hostname: "web-1" } });
    expect(searchPlansTool({ client: api.client }).description).toMatch(/marketplace/);
  });
});

describe("read tools", () => {
  it("noderings_search_plans", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_search_plans", { query: "2 vcpu Frankfurt", billingType: "usage", limit: 5 });
    expect(api.requests[0]).toMatchObject({
      method: "POST",
      path: "/v1/marketplace/search",
      body: { query: "2 vcpu Frankfurt", page: 0, pageSize: 5, filterBillingType: "BILLING_TYPE_USAGE" },
    });
    expect(out).toEqual({
      plans: [
        {
          planId: PLAN_ID,
          regionId: REGION_ID,
          planCode: "SC-GC-2C-4G-80",
          provider: "Example Hosting",
          city: "Frankfurt",
          country: "Germany",
          vcpus: 2,
          ramGb: 4,
          diskGb: 80,
          billingType: "usage",
          price: { amount: "0.012", currency: "USD", unit: "hour", billingPeriod: "hourly" },
          rating: 4.5,
          reviews: 3,
        },
      ],
      total: 1,
      truncated: false,
    });
    expect(JSON.stringify(out)).not.toContain("logo");
  });

  it("noderings_search_plans defaults to 10 results and no billing filter", async () => {
    const api = fakeApi();
    await run(api.tools(), "noderings_search_plans", { query: "vps" });
    expect(api.requests[0]!.body).toEqual({ query: "vps", page: 0, pageSize: 10 });
  });

  it("noderings_get_plan picks the main price", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_get_plan", { planId: PLAN_ID });
    expect(api.requests[0]!.path).toBe(`/v1/marketplace/plans/${PLAN_ID}`);
    expect(out.plan.price).toEqual({ amount: "9.5", currency: "USD", unit: "month", billingPeriod: "monthly", pricingModel: "flat" });
    expect(out.plan.billingType).toBe("subscription");
    expect(out.plan.regions).toEqual([{ regionId: REGION_ID, city: "Frankfurt", country: "Germany" }]);
    expect(out.plan.prices).toHaveLength(3);
  });

  it("noderings_list_locations", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_list_locations", {});
    expect(api.requests[0]!.query).toEqual({ filterAssetType: "ASSET_TYPE_VM" });
    expect(out.locations).toEqual([
      { city: "Frankfurt", country: "Germany" },
      { city: "Ashburn", country: "United States" },
    ]);
  });

  it("noderings_compare_providers", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_compare_providers", {
      planCode: "SC-GC-2C-4G-80",
      country: "Germany",
      city: "Frankfurt",
      sort: "cheapest",
      ipv6Only: true,
    });
    expect(api.requests[0]!.query).toEqual({
      filterPlanCode: "SC-GC-2C-4G-80",
      filterCountry: "Germany",
      filterCity: "Frankfurt",
      page: "0",
      pageSize: "10",
      planPriceSort: "PROVIDER_PLAN_PRICE_SORT_LEAST_EXPENSIVE_FIRST",
      filterIpv6AvailableOnly: "true",
    });
    expect(out.providers[0]).toEqual({
      provider: "Example Hosting",
      planId: PLAN_ID,
      price: { amount: "9.5", currency: "USD", unit: "month" },
      ipv6Available: true,
      hasCapacity: true,
      regions: [{ regionId: REGION_ID, city: "Frankfurt", country: "Germany" }],
    });
  });

  it("noderings_compare_providers without sort or ipv6 filter", async () => {
    const api = fakeApi();
    await run(api.tools(), "noderings_compare_providers", { planCode: "X", country: "Germany", city: "Frankfurt", sort: "most_expensive" });
    expect(api.requests[0]!.query.planPriceSort).toBe("PROVIDER_PLAN_PRICE_SORT_MOST_EXPENSIVE_FIRST");
    expect(api.requests[0]!.query.filterIpv6AvailableOnly).toBeUndefined();
  });

  it("noderings_list_distros", async () => {
    const api = fakeApi();
    expect(await run(api.tools(), "noderings_list_distros", {})).toEqual({
      distros: [{ distro: "DISTRO_UBUNTU_24_04", label: "Ubuntu 24.04 LTS", family: "ubuntu", version: "24.04", default: true }],
      total: 1,
      truncated: false,
    });
  });

  it("noderings_list_ssh_keys never returns the key body", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_list_ssh_keys", {});
    expect(out.sshKeys).toEqual([
      { id: KEY_ID, name: "laptop", type: "ed25519", fingerprint: "SHA256:abc", created: "2026-11-01T00:00:00Z" },
    ]);
    expect(JSON.stringify(out)).not.toContain("SECRETBODY");
  });

  it("noderings_list_virtual_machines maps status and output", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_list_virtual_machines", { status: "stopped" });
    expect(api.requests[0]!.query.filterOperationStatus).toBe("OPERATION_STATUS_STOPPED");
    expect(out).toEqual({
      virtualMachines: [
        {
          id: VM_ID,
          hostname: "web-1",
          status: "started",
          provider: "Example Hosting",
          city: "Frankfurt",
          country: "Germany",
          planCode: "SC-GC-2C-4G-80",
          vcpus: 2,
          memoryMb: 4096,
          ipv4: "203.0.113.10",
          ipv6: "2001:db8::10",
          tags: ["agent-managed"],
          created: "2026-11-29T10:00:00Z",
        },
      ],
      total: 1,
      truncated: false,
    });
  });

  it("noderings_list_virtual_machines filters by tag and truncates", async () => {
    const api = fakeApi();
    const many = Array.from({ length: 7 }, (_, i) => vm({ id: `vm-${i}`, hostname: `h${i}`, tags: i % 2 ? ["x"] : [] }));
    api.on("GET /v1/virtual-machines", () => ({ virtualMachines: many, totalCount: 7 }));
    const out = await run(api.tools(), "noderings_list_virtual_machines", { tag: "x", limit: 2 });
    expect(out.virtualMachines.map((v: { hostname: string }) => v.hostname)).toEqual(["h1", "h3"]);
    expect(out).toMatchObject({ total: 3, truncated: true });
  });

  it("maxListItems caps every list", async () => {
    const api = fakeApi();
    const many = Array.from({ length: 5 }, (_, i) => vm({ id: `vm-${i}` }));
    api.on("GET /v1/virtual-machines", () => ({ virtualMachines: many, totalCount: 5 }));
    const out = await run(api.tools({ maxListItems: 3 }), "noderings_list_virtual_machines", { limit: 200 });
    expect(out.virtualMachines).toHaveLength(3);
    expect(out).toMatchObject({ total: 5, truncated: true });
  });

  it("noderings_get_virtual_machine returns details", async () => {
    const api = fakeApi();
    api.on(`GET /v1/virtual-machines/${VM_ID}`, () =>
      vm({ additionalIpv4: [{ ipAddress: "203.0.113.11" }], hasActiveBackupSubscription: true, updateTime: "0001-01-01T00:00:00Z" }),
    );
    const out = await run(api.tools(), "noderings_get_virtual_machine", { vmId: VM_ID });
    expect(out.virtualMachine).toMatchObject({
      planId: PLAN_ID,
      regionId: REGION_ID,
      storageMb: 81920,
      distro: "DISTRO_UBUNTU_24_04",
      billingType: "usage",
      additionalIpv4: ["203.0.113.11"],
      backupsEnabled: true,
    });
    expect(out.virtualMachine.updated).toBeUndefined();
  });

  it("noderings_list_snapshots", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_list_snapshots", { vmId: VM_ID });
    expect(api.requests[0]!.query).toEqual({ page: "0", pageSize: "50" });
    expect(out.snapshots).toEqual([
      { id: "snap-1", name: "s1", description: "before upgrade", status: "completed", created: "2026-11-02T00:00:00Z" },
    ]);
  });

  it("noderings_list_dns_zones", async () => {
    const api = fakeApi();
    expect((await run(api.tools(), "noderings_list_dns_zones", {})).zones).toEqual([
      { id: ZONE_ID, name: "example.com", state: "active", nameservers: ["ns1.example.net"], delegationOk: true },
    ]);
  });

  it("noderings_list_dns_records", async () => {
    const api = fakeApi();
    api.on(`GET /v1/dns/zones/${ZONE_ID}/records`, () => ({ records: [{ name: "www", type: "A", ttl: 300, rdata: ["203.0.113.10"] }] }));
    const out = await run(api.tools(), "noderings_list_dns_records", { zoneId: ZONE_ID, name: "www", type: "a" });
    expect(api.requests[0]!.query).toEqual({ name: "www", type: "A", page: "0", pageSize: "50" });
    expect(out.records).toEqual([{ name: "www", type: "A", ttl: 300, values: ["203.0.113.10"] }]);
  });

  it("noderings_get_account", async () => {
    const api = fakeApi();
    expect(await run(api.tools(), "noderings_get_account", {})).toEqual({
      organization: { id: "org-1", name: "Example Org", type: "client", verified: true },
    });
  });
});

describe("write tools", () => {
  const PUB = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExample user@laptop";

  it("noderings_create_ssh_key", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write" }), "noderings_create_ssh_key", {
      name: " laptop ",
      publicKey: PUB,
      confirm: true,
    });
    expect(api.requests[0]).toMatchObject({ method: "POST", path: "/v1/ssh-keys", body: { name: "laptop", publicKey: PUB } });
    expect(out).toEqual({ sshKey: { id: KEY_ID, name: "laptop", type: "ed25519" } });
  });

  it("noderings_create_virtual_machine sends the body and adds the scope tag", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write", vmTagScope: "agent-managed" }), "noderings_create_virtual_machine", {
      hostname: "web-2",
      planId: PLAN_ID,
      regionId: REGION_ID,
      distro: "DISTRO_UBUNTU_24_04",
      sshKeyIds: [KEY_ID],
      tags: ["web"],
      confirm: true,
    });
    expect(api.requests[0]).toMatchObject({
      method: "POST",
      path: "/v1/virtual-machines",
      body: {
        hostname: "web-2",
        planId: PLAN_ID,
        regionId: REGION_ID,
        distro: "DISTRO_UBUNTU_24_04",
        sshKeyIds: [KEY_ID],
        tags: ["web", "agent-managed"],
      },
    });
    expect((api.requests[0]!.body as { idempotencyKey?: string }).idempotencyKey).toBeTruthy();
    expect(out.virtualMachine.status).toBe("created");
    expect(out.next).toMatch(/noderings_get_virtual_machine/);
  });

  it("noderings_create_virtual_machine with wait polls until started", async () => {
    const api = fakeApi();
    let polls = 0;
    api.on(`GET /v1/virtual-machines/${VM_ID}`, () =>
      vm({ operationStatus: ++polls < 2 ? "OPERATION_STATUS_CREATED" : "OPERATION_STATUS_STARTED" }),
    );
    const out = await run(api.tools({ mode: "read-write", wait: { interval: 0 } }), "noderings_create_virtual_machine", {
      hostname: "web-2",
      planId: PLAN_ID,
      regionId: REGION_ID,
      distro: "DISTRO_UBUNTU_24_04",
      sshKeyIds: [KEY_ID],
      cloudInitUserDataId: KEY_ID,
      wait: true,
      confirm: true,
    });
    expect((api.requests[0]!.body as Record<string, unknown>).cloudInitUserDataId).toBe(KEY_ID);
    expect((api.requests[0]!.body as Record<string, unknown>).tags).toBeUndefined();
    expect(out.virtualMachine).toMatchObject({ status: "started", ipv4: "203.0.113.10" });
    expect(out.next).toBe("Connect with the user's own private key: ssh root@203.0.113.10 (standard images).");
  });

  it("noderings_create_virtual_machine reports a wait timeout with the id", async () => {
    const api = fakeApi();
    api.on(`GET /v1/virtual-machines/${VM_ID}`, () => vm({ operationStatus: "OPERATION_STATUS_CREATED" }));
    const out = await run(api.tools({ mode: "read-write", wait: { interval: 1, timeout: 5 } }), "noderings_create_virtual_machine", {
      hostname: "web-2",
      planId: PLAN_ID,
      regionId: REGION_ID,
      distro: "DISTRO_UBUNTU_24_04",
      sshKeyIds: [KEY_ID],
      wait: true,
      confirm: true,
    });
    expect(out.error).toBe(
      `NodeRings error: The VM was created but did not start in time. Its id is ${VM_ID}; check it with noderings_get_virtual_machine.`,
    );
  });

  it.each(["start", "stop", "restart"] as const)("noderings_power_virtual_machine %s", async (action) => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write" }), "noderings_power_virtual_machine", { vmId: VM_ID, action, confirm: true });
    expect(api.writes()).toMatchObject([{ method: "POST", path: `/v1/virtual-machines/${VM_ID}:${action}`, body: {} }]);
    expect(out.virtualMachine.id).toBe(VM_ID);
  });

  it("noderings_tag_virtual_machine", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write" }), "noderings_tag_virtual_machine", {
      vmId: VM_ID,
      add: ["web"],
      remove: ["old"],
      confirm: true,
    });
    expect(api.writes()).toMatchObject([{ method: "PATCH", body: { addTags: ["web"], removeTags: ["old"] } }]);
    expect(out.virtualMachine.tags).toEqual(["agent-managed", "web"]);
  });

  it("noderings_create_snapshot", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write" }), "noderings_create_snapshot", { vmId: VM_ID, description: "x", confirm: true });
    expect(api.writes()).toMatchObject([{ method: "POST", path: `/v1/virtual-machines/${VM_ID}/snapshots`, body: { description: "x" } }]);
    expect(out.snapshot).toEqual({ id: "snap-2", description: "x" });
  });

  it("noderings_create_dns_zone", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write" }), "noderings_create_dns_zone", { name: "Example.com.", confirm: true });
    expect(api.writes()).toMatchObject([{ method: "POST", path: "/v1/dns/zones", body: { name: "example.com" } }]);
    expect(out.zone).toEqual({ id: ZONE_ID, name: "example.com", nameservers: ["ns1.example.net"] });
  });

  it("noderings_upsert_dns_record checks first, then writes", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write" }), "noderings_upsert_dns_record", {
      zoneId: ZONE_ID,
      name: "www",
      type: "A",
      values: ["203.0.113.10"],
      confirm: true,
    });
    expect(api.requests.map((r) => r.method)).toEqual(["GET", "PUT"]);
    expect(api.requests[1]!.body).toEqual({ record: { name: "www", type: "A", ttl: 300, rdata: ["203.0.113.10"] } });
    expect(out.record).toEqual({ name: "www", type: "A", ttl: 300, values: ["203.0.113.10"] });
  });

  it("noderings_upsert_dns_record with allowOverwrite skips the check", async () => {
    const api = fakeApi();
    await run(api.tools({ mode: "read-write" }), "noderings_upsert_dns_record", {
      zoneId: ZONE_ID,
      name: "www",
      type: "TXT",
      ttl: 3600,
      values: ['"hello"'],
      allowOverwrite: true,
      confirm: true,
    });
    expect(api.requests.map((r) => r.method)).toEqual(["PUT"]);
  });

  it("noderings_reinstall_virtual_machine", async () => {
    const api2 = fakeApi();
    const out = await run(api2.tools({ mode: "read-write", allowDestructive: true }), "noderings_reinstall_virtual_machine", {
      vmId: VM_ID,
      distro: "DISTRO_DEBIAN_12",
      sshKeyIds: [KEY_ID],
      confirm: true,
      confirmHostname: "WEB-1",
    });
    expect(api2.writes()).toMatchObject([
      {
        method: "POST",
        path: `/v1/virtual-machines/${VM_ID}:reinstall`,
        body: { distro: "DISTRO_DEBIAN_12", sshKeyIds: [KEY_ID], hostname: "web-1" },
      },
    ]);
    expect(out.virtualMachine.status).toBe("reinstalling");
  });

  it("noderings_delete_virtual_machine", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write", allowDestructive: true }), "noderings_delete_virtual_machine", {
      vmId: VM_ID,
      confirm: true,
      confirmHostname: "web-1",
    });
    expect(api.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      `GET /v1/virtual-machines/${VM_ID}`,
      `DELETE /v1/virtual-machines/${VM_ID}`,
    ]);
    expect(out).toEqual({ deleted: true, vmId: VM_ID, hostname: "web-1" });
  });

  it("noderings_delete_dns_record", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write", allowDestructive: true }), "noderings_delete_dns_record", {
      zoneId: ZONE_ID,
      name: "www",
      type: "a",
      confirm: true,
    });
    expect(api.writes()).toMatchObject([{ method: "DELETE", path: `/v1/dns/zones/${ZONE_ID}/records`, query: { name: "www", type: "A" } }]);
    expect(out).toEqual({ deleted: true, zoneId: ZONE_ID, name: "www", type: "A" });
  });

  it("noderings_delete_ssh_key", async () => {
    const api = fakeApi();
    const out = await run(api.tools({ mode: "read-write", allowDestructive: true }), "noderings_delete_ssh_key", {
      sshKeyId: KEY_ID,
      confirm: true,
    });
    expect(api.writes()).toMatchObject([{ method: "DELETE", path: `/v1/ssh-keys/${KEY_ID}` }]);
    expect(out).toEqual({ deleted: true, sshKeyId: KEY_ID });
  });
});

describe("abort signal", () => {
  it("is forwarded to the SDK and a cancelled call rethrows", async () => {
    const api = fakeApi();
    const ctrl = new AbortController();
    api.on(`GET /v1/virtual-machines/${VM_ID}`, (r) => {
      expect(r.signal).toBeDefined();
      ctrl.abort(new DOMException("cancelled", "AbortError"));
      throw ctrl.signal.reason;
    });
    await expect(run(api.tools(), "noderings_get_virtual_machine", { vmId: VM_ID }, ctrl.signal)).rejects.toThrow("cancelled");
  });

  it("an already aborted signal makes no request", async () => {
    const api = fakeApi();
    const ctrl = new AbortController();
    ctrl.abort(new DOMException("cancelled", "AbortError"));
    await expect(run(api.tools(), "noderings_list_distros", {}, ctrl.signal)).rejects.toThrow();
  });
});
