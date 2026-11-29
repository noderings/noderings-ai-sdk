import { describe, expect, it } from "vitest";
import * as f from "../src/format.js";
import { fakeApi, PLAN_ID, run, VM_ID, ZONE_ID } from "./fake-api.js";

describe("format", () => {
  it("enum words", () => {
    expect(f.enumWord("OPERATION_STATUS_STARTED")).toBe("started");
    expect(f.enumWord("OPERATION_STATUS_UNSPECIFIED")).toBeUndefined();
    expect(f.enumWord(undefined)).toBeUndefined();
    expect(f.enumWord("SOMETHING_NEW")).toBe("SOMETHING_NEW");
  });

  it("amounts", () => {
    expect(f.amount("9.000000")).toBe("9");
    expect(f.amount("0.015000")).toBe("0.015");
    expect(f.amount("12")).toBe("12");
    expect(f.amount("n/a")).toBe("n/a");
    expect(f.amount("")).toBeUndefined();
  });

  it("clean drops empty values recursively", () => {
    expect(f.clean({ a: 1, b: undefined, c: null, d: "", e: [{ x: "", y: 0 }], g: { h: undefined } })).toEqual({
      a: 1,
      e: [{ y: 0 }],
      g: {},
    });
  });

  it("capped", () => {
    expect(f.capped("x", [1, 2, 3], 2)).toEqual({ x: [1, 2], total: 3, truncated: true });
    expect(f.capped("x", [1], 5, 1)).toEqual({ x: [1], total: 1, truncated: false });
  });

  it("organization and VM with missing fields", () => {
    expect(f.clean(f.organization(undefined))).toEqual({});
    expect(f.clean(f.virtualMachine({}, true))).toEqual({ tags: [] });
  });
});

describe("empty API answers", () => {
  it("every read tool copes with {}", async () => {
    const api = fakeApi();
    for (const route of [
      "POST /v1/marketplace/search",
      `GET /v1/marketplace/plans/${PLAN_ID}`,
      "GET /v1/marketplace/regions",
      "GET /v1/marketplace/providers",
      "GET /v1/distros",
      "GET /v1/ssh-keys",
      "GET /v1/virtual-machines",
      `GET /v1/virtual-machines/${VM_ID}/snapshots`,
      "GET /v1/dns/zones",
      `GET /v1/dns/zones/${ZONE_ID}/records`,
      "GET /v1/organization",
      "POST /v1/ssh-keys",
      `POST /v1/virtual-machines/${VM_ID}/snapshots`,
      "POST /v1/dns/zones",
      "POST /v1/virtual-machines",
    ]) {
      api.on(route, () => ({}));
    }
    const tools = api.tools({ mode: "read-write" });
    const cases: [string, Record<string, unknown>, unknown][] = [
      ["noderings_search_plans", { query: "x" }, { plans: [], total: 0, truncated: false }],
      ["noderings_get_plan", { planId: PLAN_ID }, { plan: { prices: [], regions: [] } }],
      ["noderings_list_locations", {}, { locations: [], total: 0, truncated: false }],
      ["noderings_compare_providers", { planCode: "x", country: "y", city: "z" }, { providers: [], total: 0, truncated: false }],
      ["noderings_list_distros", {}, { distros: [], total: 0, truncated: false }],
      ["noderings_list_ssh_keys", {}, { sshKeys: [], total: 0, truncated: false }],
      ["noderings_list_virtual_machines", {}, { virtualMachines: [], total: 0, truncated: false }],
      ["noderings_list_snapshots", { vmId: VM_ID }, { snapshots: [], total: 0, truncated: false }],
      ["noderings_list_dns_zones", {}, { zones: [], total: 0, truncated: false }],
      ["noderings_list_dns_records", { zoneId: ZONE_ID }, { records: [], total: 0, truncated: false }],
      ["noderings_get_account", {}, { organization: {} }],
      ["noderings_create_ssh_key", { name: "k", publicKey: "ssh-rsa AAAA", confirm: true }, { sshKey: {} }],
      ["noderings_create_snapshot", { vmId: VM_ID, confirm: true }, { snapshot: {} }],
    ];
    for (const [name, input, expected] of cases) expect(await run(tools, name, input), name).toEqual(expected);
    const zone = await run(tools, "noderings_create_dns_zone", { name: "example.com", confirm: true });
    expect(zone.zone).toEqual({ nameservers: [] });
    const created = await run(tools, "noderings_create_virtual_machine", {
      hostname: "a",
      planId: PLAN_ID,
      regionId: PLAN_ID,
      distro: "DISTRO_X",
      sshKeyIds: [PLAN_ID],
      wait: true,
      confirm: true,
    });
    expect(created.virtualMachine).toEqual({ tags: [] });
    expect(api.requests.filter((r) => r.method === "POST" && r.path === `/v1/virtual-machines/${VM_ID}/snapshots`)[0]!.body).toEqual({});
  });
});
