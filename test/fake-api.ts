// A fake NodeRings API for unit tests: a fetch function that records every request, checks that
// the method and path exist in api/openapi.json (the API description the SDK is generated from),
// and answers from per-route handlers.
import { readFileSync } from "node:fs";
import { NodeRings } from "noderings";
import { type NodeRingsToolsOptions, nodeRingsTools } from "../src/index.js";

const spec = JSON.parse(readFileSync(new URL("../api/openapi.json", import.meta.url), "utf8")) as {
  paths: Record<string, Record<string, unknown>>;
};
const known = Object.entries(spec.paths).flatMap(([template, ops]) =>
  Object.keys(ops)
    .filter((m) => ["get", "post", "put", "patch", "delete"].includes(m))
    .map((m) => ({ method: m.toUpperCase(), re: new RegExp(`^${template.replace(/\{[^}]+\}/g, "[^/:]+")}$`) })),
);

export function inSpec(method: string, path: string): boolean {
  return known.some((k) => k.method === method && k.re.test(path));
}

export interface Req {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  headers: Headers;
  signal: AbortSignal | undefined;
}

type Handler = (r: Req) => Response | unknown;

export const VM_ID = "11111111-1111-4111-8111-111111111111";
export const PLAN_ID = "22222222-2222-4222-8222-222222222222";
export const REGION_ID = "33333333-3333-4333-8333-333333333333";
export const KEY_ID = "44444444-4444-4444-8444-444444444444";
export const ZONE_ID = "55555555-5555-4555-8555-555555555555";
export const OTHER_VM_ID = "66666666-6666-4666-8666-666666666666";
export const ORDER_ID = "77777777-7777-4777-8777-777777777777";
export const CONTACT_ID = "88888888-8888-4888-8888-888888888888";
export const CARD_ID = "99999999-9999-4999-8999-999999999999";
export const DOMAIN = "evergreencoffee.com";

export function domainRow(name: string, availability = "DOMAIN_AVAILABILITY_AVAILABLE") {
  return {
    name,
    tld: name.split(".").slice(1).join("."),
    availability,
    currency: "USD",
    firstYearPrice: "10.460000",
    renewalPrice: "12.000000",
    isPromotion: false,
    priceGapWarning: false,
  };
}

export function registeredDomain(over: Record<string, unknown> = {}) {
  return {
    id: "d-1",
    name: DOMAIN,
    tld: "com",
    state: "REGISTERED_DOMAIN_STATE_ACTIVE",
    holds: [],
    registrarName: "Example Registrar",
    expiresAt: "2027-12-03T00:00:00Z",
    renewBy: "2027-12-03T00:00:00Z",
    autoRenew: true,
    renewal: { currency: "USD", renewalPrice: "12.000000", privacyPrice: "0", maxExtendYears: 9 },
    transferLock: true,
    whoisPrivacy: false,
    nsMode: "DOMAIN_NS_MODE_NODERINGS",
    nameservers: ["ans1.example.net", "ans2.example.net"],
    dnssec: { mode: "DOMAIN_DNSSEC_MODE_MANAGED", status: "DOMAIN_DNSSEC_STATUS_ACTIVE", allowed: true },
    verification: { status: "DOMAIN_VERIFICATION_STATUS_VERIFIED" },
    transferOut: { state: "DOMAIN_TRANSFER_OUT_STATE_NONE" },
    registrantDisplayName: "Ada Lovelace",
    ...over,
  };
}

export function domainOrder(over: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    state: "DOMAIN_ORDER_STATE_QUOTED",
    currency: "USD",
    subtotal: "10.46",
    taxAmount: "1.64",
    total: "12.10",
    termsVersion: "2026-12-01",
    items: [
      {
        id: "i-1",
        kind: "DOMAIN_ORDER_ITEM_KIND_REGISTER",
        domainName: DOMAIN,
        years: 1,
        sellPrice: "10.46",
        privacyPrice: "0",
        renewalPrice: "12.00",
        lineTotal: "12.10",
        state: "DOMAIN_ORDER_ITEM_STATE_PENDING",
        stage: "DOMAIN_ORDER_ITEM_STAGE_PENDING",
        autoRenew: false,
      },
    ],
    ...over,
  };
}

export function domainQuote(over: Record<string, unknown> = {}) {
  return {
    orderId: ORDER_ID,
    currency: "USD",
    lines: [
      {
        domainName: DOMAIN,
        kind: "DOMAIN_ORDER_ITEM_KIND_REGISTER",
        years: 1,
        subtotal: "10.46",
        taxAmount: "1.64",
        total: "12.10",
        renewalPrice: "12.00",
        available: true,
      },
    ],
    subtotal: "10.46",
    taxAmount: "1.64",
    total: "12.10",
    termsVersion: "2026-12-01",
    termsUrl: "/legal/domain-terms",
    mitConsentRequired: false,
    state: "DOMAIN_ORDER_STATE_QUOTED",
    ...over,
  };
}

export function vm(over: Record<string, unknown> = {}) {
  return {
    id: VM_ID,
    hostname: "web-1",
    operationStatus: "OPERATION_STATUS_STARTED",
    providerName: "Example Hosting",
    regionCity: "Frankfurt",
    regionCountry: "Germany",
    planCode: "SC-GC-2C-4G-80",
    planId: PLAN_ID,
    regionId: REGION_ID,
    cpu: 2,
    memory: 4096,
    storage: 81920,
    ipv4: "203.0.113.10",
    ipv6: "2001:db8::10",
    tags: ["agent-managed"],
    distro: "DISTRO_UBUNTU_24_04",
    planBillingType: "BILLING_TYPE_USAGE",
    createTime: "2026-11-29T10:00:00Z",
    ...over,
  };
}

/** Default answers: one of everything. Tests override routes with `api.on(...)`. */
function defaults(): Map<string, Handler> {
  return new Map<string, Handler>([
    [
      "POST /v1/marketplace/search",
      () => ({
        results: [
          {
            planId: PLAN_ID,
            regionId: REGION_ID,
            planCode: "SC-GC-2C-4G-80",
            organizationName: "Example Hosting",
            regionCity: "Frankfurt",
            regionCountry: "Germany",
            vcpus: 2,
            ramGb: 4,
            diskGb: 80,
            billingType: "BILLING_TYPE_USAGE",
            planPrice: { unitAmount: "0.012000", currency: "USD", unitName: "hour", billingPeriod: "BILLING_PERIOD_HOURLY" },
            providerLogoUrl: "https://example.com/logo.png",
            rating: 4.5,
            totalReviews: 3,
          },
        ],
        totalCount: 1,
      }),
    ],
    [
      `GET /v1/marketplace/plans/${PLAN_ID}`,
      () => ({
        planId: PLAN_ID,
        planCode: "SC-GC-2C-4G-80",
        organizationName: "Example Hosting",
        vcpus: 2,
        ramGb: 4,
        diskGb: 80,
        billingType: "BILLING_TYPE_SUBSCRIPTION",
        planPrices: [
          { unitAmount: "0", productType: "PRODUCT_TYPE_ADDON", currency: "USD" },
          { unitAmount: "0.000000", currency: "USD", unitName: "month" },
          {
            unitAmount: "9.500000",
            currency: "USD",
            unitName: "month",
            billingPeriod: "BILLING_PERIOD_MONTHLY",
            pricingModel: "PRICING_MODEL_FLAT",
            minimumCharge: "0",
          },
        ],
        planRegions: [{ regionId: REGION_ID, city: "Frankfurt", country: "Germany", latitude: 50.1 }],
      }),
    ],
    [
      "GET /v1/marketplace/regions",
      () => ({
        regions: [
          { city: "Frankfurt", country: "Germany" },
          { city: "Ashburn", country: "United States" },
        ],
      }),
    ],
    [
      "GET /v1/marketplace/providers",
      () => ({
        providers: [
          {
            organizationName: "Example Hosting",
            planId: PLAN_ID,
            planPrices: [{ unitAmount: "9.5", currency: "USD", unitName: "month" }],
            ipv6AvailableInFilteredRegion: true,
            hasCapacityInFilteredRegion: true,
            ddosProvider: "",
            planRegions: [{ regionId: REGION_ID, city: "Frankfurt", country: "Germany" }],
          },
        ],
        totalCount: 1,
      }),
    ],
    [
      "GET /v1/distros",
      () => ({
        distros: [{ distro: "DISTRO_UBUNTU_24_04", label: "Ubuntu 24.04 LTS", family: "ubuntu", version: "24.04", isDefault: true }],
      }),
    ],
    [
      "GET /v1/ssh-keys",
      () => ({
        sshKeys: [
          {
            id: KEY_ID,
            name: "laptop",
            keyType: "ed25519",
            fingerprint: "SHA256:abc",
            publicKey: "ssh-ed25519 AAAASECRETBODY",
            timestamps: { createTime: "2026-11-01T00:00:00Z" },
          },
        ],
        totalCount: 1,
      }),
    ],
    [
      "POST /v1/ssh-keys",
      (r) => ({ sshKey: { id: KEY_ID, name: (r.body as { name: string }).name, keyType: "ed25519", publicKey: "ssh-ed25519 AAAA" } }),
    ],
    [`DELETE /v1/ssh-keys/${KEY_ID}`, () => ({ success: true })],
    ["GET /v1/virtual-machines", () => ({ virtualMachines: [vm()], totalCount: 1 })],
    [`GET /v1/virtual-machines/${VM_ID}`, () => vm()],
    [
      "POST /v1/virtual-machines",
      (r) => ({
        success: true,
        virtualMachine: vm({ ...(r.body as object), operationStatus: "OPERATION_STATUS_CREATED", ipv4: "", ipv6: "" }),
      }),
    ],
    [`POST /v1/virtual-machines/${VM_ID}:start`, () => vm()],
    [`POST /v1/virtual-machines/${VM_ID}:stop`, () => vm({ operationStatus: "OPERATION_STATUS_STOPPED" })],
    [`POST /v1/virtual-machines/${VM_ID}:restart`, () => vm()],
    [`PATCH /v1/virtual-machines/${VM_ID}`, (r) => vm({ tags: ["agent-managed", ...((r.body as { addTags?: string[] }).addTags ?? [])] })],
    [`POST /v1/virtual-machines/${VM_ID}:reinstall`, () => vm({ operationStatus: "OPERATION_STATUS_REINSTALLING" })],
    [`DELETE /v1/virtual-machines/${VM_ID}`, () => ({ success: true })],
    [
      `GET /v1/virtual-machines/${VM_ID}/snapshots`,
      () => ({
        snapshots: [
          {
            id: "snap-1",
            name: "s1",
            description: "before upgrade",
            operationStatus: "SNAPSHOT_OPERATION_STATUS_COMPLETED",
            createdAt: "0001-01-01T00:00:00Z",
            timestamps: { createTime: "2026-11-02T00:00:00Z" },
          },
        ],
        totalCount: 1,
      }),
    ],
    [`POST /v1/virtual-machines/${VM_ID}/snapshots`, () => ({ success: true, snapshot: { id: "snap-2", description: "x" } })],
    [
      "GET /v1/dns/zones",
      () => ({
        zones: [
          {
            id: ZONE_ID,
            name: "example.com",
            state: "DNS_ZONE_STATE_ACTIVE",
            assignedNameservers: ["ns1.example.net"],
            delegationOk: true,
          },
        ],
        totalCount: 1,
      }),
    ],
    [
      "POST /v1/dns/zones",
      (r) => ({ zone: { id: ZONE_ID, name: (r.body as { name: string }).name, assignedNameservers: ["ns1.example.net"] } }),
    ],
    [`GET /v1/dns/zones/${ZONE_ID}/records`, () => ({ records: [], totalCount: 0 })],
    [`PUT /v1/dns/zones/${ZONE_ID}/records`, (r) => (r.body as { record: unknown }).record],
    [`DELETE /v1/dns/zones/${ZONE_ID}/records`, () => ({ success: true })],
    [
      "POST /v1/registrar/search",
      (r) => {
        const q = (r.body as { query: string }).query.toLowerCase().replace(/[^a-z0-9.]/g, "");
        const label = q.split(".")[0];
        return {
          query: q,
          normalizedLabel: label,
          results: [domainRow(`${label}.com`), domainRow(`${label}.net`, "DOMAIN_AVAILABILITY_TAKEN")],
        };
      },
    ],
    ["POST /v1/registrar/check", (r) => ({ results: (r.body as { names: string[] }).names.map((n) => domainRow(n)) })],
    [
      "GET /v1/registrar/tlds",
      () => ({
        tlds: [
          {
            tld: "com",
            currency: "USD",
            registerPrice: "10.46",
            renewPrice: "12.00",
            transferPrice: "12.00",
            restorePrice: "80.00",
            featured: true,
          },
          {
            tld: "dev",
            currency: "USD",
            registerPrice: "14.00",
            renewPrice: "14.00",
            transferPrice: "14.00",
            restorePrice: "80.00",
            privacyPrice: "0",
          },
        ],
        totalCount: 2,
      }),
    ],
    ["GET /v1/registrar/domains", () => ({ domains: [registeredDomain()], totalCount: 1 })],
    [`GET /v1/registrar/domains/${DOMAIN}`, () => registeredDomain()],
    [
      `GET /v1/registrar/domains/${DOMAIN}/events`,
      () => ({
        events: [
          {
            id: "e-1",
            kind: "DOMAIN_EVENT_KIND_REGISTERED",
            actorName: "NodeRings",
            ip: "198.51.100.7",
            summary: "Registered for 1 year",
            createTime: "2026-12-03T10:00:00Z",
          },
        ],
        totalCount: 1,
      }),
    ],
    [
      "GET /v1/registrar/contacts",
      () => ({
        contacts: [
          {
            id: CONTACT_ID,
            label: "Main",
            firstName: "Ada",
            lastName: "Lovelace",
            email: "ada@example.com",
            phone: "+31201234567",
            street: "1 Example Street",
            country: "NL",
            isDefault: true,
            emailVerified: true,
          },
        ],
        totalCount: 1,
      }),
    ],
    [`GET /v1/registrar/orders/${ORDER_ID}`, () => domainOrder()],
    ["POST /v1/registrar/orders", () => domainOrder({ state: "DOMAIN_ORDER_STATE_DRAFT" })],
    [`POST /v1/registrar/orders/${ORDER_ID}/price`, () => domainQuote()],
    [
      `POST /v1/registrar/orders/${ORDER_ID}/checkout`,
      () => ({
        state: "DOMAIN_ORDER_STATE_PROCESSING",
        order: domainOrder({ state: "DOMAIN_ORDER_STATE_PROCESSING" }),
        requiresAction: false,
        paymentIntentId: "pi_1",
      }),
    ],
    [
      `POST /v1/registrar/domains/${DOMAIN}/renew`,
      () => domainOrder({ items: [{ id: "i-2", kind: "DOMAIN_ORDER_ITEM_KIND_RENEW", domainName: DOMAIN, years: 2 }] }),
    ],
    [`PUT /v1/registrar/domains/${DOMAIN}/nameservers`, (r) => registeredDomain(r.body as Record<string, unknown>)],
    [
      `PUT /v1/registrar/domains/${DOMAIN}/auto-renew`,
      (r) => registeredDomain({ autoRenew: (r.body as { autoRenew: boolean }).autoRenew }),
    ],
    [`PUT /v1/registrar/domains/${DOMAIN}/lock`, () => registeredDomain({ transferLock: true })],
    [
      `PUT /v1/registrar/domains/${DOMAIN}/dnssec`,
      (r) => registeredDomain({ dnssec: { mode: (r.body as { mode: string }).mode, status: "DOMAIN_DNSSEC_STATUS_PENDING" } }),
    ],
    [
      "GET /v1/payment-methods",
      () => ({ paymentMethods: [{ id: CARD_ID, type: "card", brand: "visa", last4: "4242", isDefault: true }], totalCount: 1 }),
    ],
    [
      "GET /v1/organization",
      () => ({ organization: { id: "org-1", name: "Example Org", type: "ORGANIZATION_TYPE_CLIENT", isVerified: true, owner: "someone" } }),
    ],
  ]);
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function apiError(status: number, code: number, message: string, reason = "", metadata?: Record<string, string>): Response {
  const details = reason ? [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason, ...(metadata ? { metadata } : {}) }] : [];
  return json({ code, message, details }, status);
}

export function fakeApi() {
  const routes = defaults();
  const requests: Req[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const r: Req = {
      method: init?.method ?? "GET",
      path: decodeURIComponent(url.pathname),
      query: Object.fromEntries(url.searchParams),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      headers: new Headers(init?.headers),
      signal: init?.signal ?? undefined,
    };
    if (!inSpec(r.method, url.pathname)) throw new Error(`fake API: ${r.method} ${r.path} is not in api/openapi.json`);
    requests.push(r);
    if (init?.signal?.aborted) throw init.signal.reason;
    const h = routes.get(`${r.method} ${r.path}`);
    if (!h) return apiError(404, 5, "not found");
    const out = h(r);
    return out instanceof Response ? out : json(out);
  };
  const client = new NodeRings({ token: "test", fetch: fetch as typeof globalThis.fetch, minBackoff: 0, maxBackoff: 0, maxRetries: 1 });
  return {
    client,
    requests,
    fetch,
    on(route: string, h: Handler) {
      routes.set(route, h);
    },
    writes: () => requests.filter((r) => r.method !== "GET"),
    tools: (opts: NodeRingsToolsOptions = {}) => nodeRingsTools({ client, ...opts }),
  };
}

/** Run one tool's execute the way the AI SDK does. */
// biome-ignore lint/suspicious/noExplicitAny: test helper over an untyped ToolSet
export async function run(tools: Record<string, any>, name: string, input: unknown, signal?: AbortSignal): Promise<any> {
  const t = tools[name];
  if (!t) throw new Error(`no tool ${name}`);
  return t.execute(input, { toolCallId: "call-1", messages: [], abortSignal: signal, context: {} });
}
