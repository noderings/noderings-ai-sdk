import { describe, expect, it } from "vitest";
import { nodeRingsToolApproval } from "../src/index.js";
import { DEFINITIONS } from "../src/registry.js";
import { apiError, CARD_ID, CONTACT_ID, DOMAIN, domainOrder, domainQuote, fakeApi, ORDER_ID, run } from "./fake-api.js";

const rw = (api: ReturnType<typeof fakeApi>, extra = {}) => api.tools({ mode: "read-write", ...extra });
const route = (api: ReturnType<typeof fakeApi>) => api.requests.map((r) => `${r.method} ${r.path}`);

describe("domain read tools", () => {
  it("noderings_search_domains searches each keyword in turn and merges the rows", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_search_domains", {
      keywords: ["evergreen coffee", "evergreencoffee.com"],
      tlds: [".COM", "net"],
      includeSuggestions: true,
    });
    expect(route(api)).toEqual(["POST /v1/registrar/search", "POST /v1/registrar/search"]);
    expect(api.requests[0]!.body).toEqual({ query: "evergreen coffee", tlds: ["com", "net"], includeSuggestions: true });
    expect(out.domains).toEqual([
      { name: "evergreencoffee.com", availability: "available", currency: "USD", firstYearPrice: "10.46", renewalPrice: "12" },
      { name: "evergreencoffee.net", availability: "taken", currency: "USD", firstYearPrice: "10.46", renewalPrice: "12" },
    ]);
    expect(out.total).toBe(2);
    expect(out.next).toMatch(/noderings_create_domain_order/);
  });

  it("noderings_search_domains needs 1 to 5 keywords", () => {
    const schema = DEFINITIONS.find((d) => d.name === "noderings_search_domains")!.inputSchema;
    expect(schema.safeParse({ keywords: [] }).success).toBe(false);
    expect(schema.safeParse({ keywords: ["a", "b", "c", "d", "e", "f"] }).success).toBe(false);
    expect(schema.safeParse({ keywords: ["evergreen coffee"] }).success).toBe(true);
  });

  it("noderings_check_domains", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_check_domains", { names: ["Example.ORG."] });
    expect(api.requests[0]!.body).toEqual({ names: ["example.org"] });
    expect(out.domains[0]).toMatchObject({ name: "example.org", availability: "available" });
  });

  it("noderings_list_tld_prices filters by TLD", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_list_tld_prices", { tlds: ["dev"] });
    expect(out.tlds).toEqual([
      { tld: "dev", currency: "USD", registerPrice: "14", renewPrice: "14", transferPrice: "14", restorePrice: "80" },
    ]);
    expect(api.requests[0]!.query).toMatchObject({ pageSize: "1000" });
    const featured = await run(api.tools(), "noderings_list_tld_prices", { featuredOnly: true });
    expect(api.requests[1]!.query).toMatchObject({ featuredOnly: "true", pageSize: "50" });
    expect(featured.total).toBe(2);
  });

  it("noderings_list_domains and noderings_get_domain", async () => {
    const api = fakeApi();
    const list = await run(api.tools(), "noderings_list_domains", { search: "coffee", expiringSoon: true, needsAttention: true });
    expect(api.requests[0]!.query).toMatchObject({ search: "coffee", expiringSoon: "true", needsAttention: "true" });
    expect(list.domains[0]).toMatchObject({ name: DOMAIN, state: "active", dns: "noderings", dnssec: "active", autoRenew: true });
    expect(list.domains[0].holds).toBeUndefined();

    const one = await run(api.tools(), "noderings_get_domain", { name: "EvergreenCoffee.com." });
    expect(api.requests[1]!.path).toBe(`/v1/registrar/domains/${DOMAIN}`);
    expect(one.domain).toMatchObject({
      registrar: "Example Registrar",
      dnssecMode: "managed",
      renewal: { pricePerYear: "12", maxExtendYears: 9 },
    });
    expect(one.domain.transferOut).toBeUndefined();
  });

  it("noderings_list_domain_events leaves out IP addresses", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_list_domain_events", { name: DOMAIN });
    expect(out.events).toEqual([{ kind: "registered", summary: "Registered for 1 year", actor: "NodeRings", at: "2026-12-03T10:00:00Z" }]);
    expect(JSON.stringify(out)).not.toContain("198.51.100.7");
  });

  it("noderings_list_domain_contacts returns only summary fields", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_list_domain_contacts", { search: "ada" });
    expect(out.contacts).toEqual([
      {
        id: CONTACT_ID,
        label: "Main",
        name: "Ada Lovelace",
        country: "NL",
        email: "ada@example.com",
        isDefault: true,
        emailVerified: true,
      },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/Street|\+3120/);
  });

  it("noderings_get_domain_order", async () => {
    const api = fakeApi();
    const out = await run(api.tools(), "noderings_get_domain_order", { orderId: ORDER_ID });
    expect(out.order).toMatchObject({ id: ORDER_ID, state: "quoted", total: "12.1", items: [{ kind: "register", domainName: DOMAIN }] });
  });
});

describe("domain orders", () => {
  it("noderings_create_domain_order creates and prices an order, charging nothing", async () => {
    const api = fakeApi();
    const out = await run(rw(api), "noderings_create_domain_order", {
      names: ["EvergreenCoffee.com"],
      years: 2,
      autoRenew: true,
      contactId: CONTACT_ID,
      confirm: true,
    });
    expect(route(api)).toEqual(["POST /v1/registrar/orders", `POST /v1/registrar/orders/${ORDER_ID}/price`]);
    const body = api.requests[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      items: [{ kind: "DOMAIN_ORDER_ITEM_KIND_REGISTER", domainName: DOMAIN, years: 2, autoRenew: true }],
      contactId: CONTACT_ID,
      nsMode: "DOMAIN_NS_MODE_NODERINGS",
    });
    expect(body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(out.quote).toMatchObject({
      total: "12.1",
      termsVersion: "2026-12-01",
      termsUrl: "https://noderings.com/legal/domain-terms",
      mitConsentRequired: false,
    });
    expect(out.next).toMatch(/Nothing is charged yet/);
  });

  it("custom nameservers on a new order", async () => {
    const api = fakeApi();
    await run(rw(api), "noderings_create_domain_order", {
      names: [DOMAIN],
      nameservers: ["NS1.example.net.", "ns2.example.net"],
      confirm: true,
    });
    expect(api.requests[0]!.body).toMatchObject({ nsMode: "DOMAIN_NS_MODE_CUSTOM", nameservers: ["ns1.example.net", "ns2.example.net"] });
  });

  it("an order that needs a billing address points at the portal", async () => {
    const api = fakeApi();
    api.on(`POST /v1/registrar/orders/${ORDER_ID}/price`, () => domainQuote({ taxRequiresAddress: true }));
    const out = await run(rw(api), "noderings_create_domain_order", { names: [DOMAIN], confirm: true });
    expect(out.next).toContain(`https://noderings.com/domains/checkout/${ORDER_ID}`);
  });

  it("noderings_renew_domain creates a renew order", async () => {
    const api = fakeApi();
    const out = await run(rw(api), "noderings_renew_domain", { name: DOMAIN, years: 2, confirm: true });
    expect(route(api)).toEqual([`POST /v1/registrar/domains/${DOMAIN}/renew`, `POST /v1/registrar/orders/${ORDER_ID}/price`]);
    expect(api.requests[0]!.body).toMatchObject({ years: 2 });
    expect(out.order.items[0]).toMatchObject({ kind: "renew", years: 2 });
  });
});

describe("noderings_checkout_domain_order", () => {
  const pay = { orderId: ORDER_ID, acceptTermsVersion: "2026-12-01", mitConsent: false, expectedTotal: "12.10", confirm: true };

  it("re-prices, then charges the default card", async () => {
    const api = fakeApi();
    const out = await run(rw(api), "noderings_checkout_domain_order", pay);
    expect(route(api)).toEqual([
      "GET /v1/payment-methods",
      `POST /v1/registrar/orders/${ORDER_ID}/price`,
      `POST /v1/registrar/orders/${ORDER_ID}/checkout`,
    ]);
    expect(api.requests[0]!.query).toEqual({ onlyDefault: "true" });
    expect(api.requests[2]!.body).toEqual({
      paymentMethodId: CARD_ID,
      idempotencyKey: `checkout:${ORDER_ID}:${CARD_ID}`,
      acceptTermsVersion: "2026-12-01",
      mitConsent: false,
    });
    expect(out.order.state).toBe("processing");
    expect(out.next).toMatch(/noderings_get_domain_order/);
  });

  it("uses the given card", async () => {
    const api = fakeApi();
    await run(rw(api), "noderings_checkout_domain_order", { ...pay, paymentMethodId: "pm_1" });
    expect(route(api)[0]).toBe(`POST /v1/registrar/orders/${ORDER_ID}/price`);
    expect(api.requests[1]!.body).toMatchObject({ paymentMethodId: "pm_1" });
  });

  it("needs explicit confirmation", async () => {
    const api = fakeApi();
    const out = await run(rw(api), "noderings_checkout_domain_order", { ...pay, confirm: false });
    expect(out.error).toMatch(/cannot be undone/);
    expect(api.requests).toHaveLength(0);
  });

  it.each([
    ["a changed total", { expectedTotal: "9.99" }, {}, /total is now 12.1 USD, not 9.99/],
    ["other terms", { acceptTermsVersion: "2025-01-01" }, {}, /current terms version is 2026-12-01/],
    ["missing MIT consent", {}, { mitConsentRequired: true }, /consent to future card charges/],
  ])("refuses %s without charging", async (_what, input, quote, msg) => {
    const api = fakeApi();
    api.on(`POST /v1/registrar/orders/${ORDER_ID}/price`, () => domainQuote(quote));
    const out = await run(rw(api), "noderings_checkout_domain_order", { ...pay, ...input });
    expect(out.error).toMatch(msg);
    expect(route(api)).not.toContain(`POST /v1/registrar/orders/${ORDER_ID}/checkout`);
  });

  it("refuses without a saved card", async () => {
    const api = fakeApi();
    api.on("GET /v1/payment-methods", () => ({ paymentMethods: [], totalCount: 0 }));
    const out = await run(rw(api), "noderings_checkout_domain_order", pay);
    expect(out.error).toMatch(/no saved card/);
    expect(api.writes()).toHaveLength(0);
  });

  it("3-D Secure returns the portal link as a result", async () => {
    const api = fakeApi();
    const portal = `https://noderings.com/domains/checkout/${ORDER_ID}`;
    api.on(`POST /v1/registrar/orders/${ORDER_ID}/checkout`, () =>
      apiError(400, 9, "This card needs verification.", "REQUIRES_PORTAL_VERIFICATION", { portal_url: portal }),
    );
    const out = await run(rw(api), "noderings_checkout_domain_order", pay);
    expect(out).toEqual({
      status: "requires_portal_verification",
      portalUrl: portal,
      message: "The card needs 3-D Secure; the user must finish this purchase in the NodeRings portal.",
    });
  });

  it("requiresAction is handled the same way, without the client secret", async () => {
    const api = fakeApi();
    api.on(`POST /v1/registrar/orders/${ORDER_ID}/checkout`, () => ({
      requiresAction: true,
      clientSecret: "pi_secret_x",
      order: domainOrder(),
    }));
    const out = await run(rw(api), "noderings_checkout_domain_order", pay);
    expect(out.status).toBe("requires_portal_verification");
    expect(JSON.stringify(out)).not.toContain("pi_secret_x");
  });

  it("other checkout errors stay errors", async () => {
    const api = fakeApi();
    api.on(`POST /v1/registrar/orders/${ORDER_ID}/checkout`, () =>
      apiError(400, 9, "The card was declined. Try another card.", "CARD_DECLINED"),
    );
    const out = await run(rw(api), "noderings_checkout_domain_order", pay);
    expect(out.error).toBe("NodeRings error: The card was declined. Try another card.");
  });

  it("dry run reads the order and sends no POST", async () => {
    const api = fakeApi();
    const out = await run(rw(api, { dryRun: true }), "noderings_checkout_domain_order", pay);
    expect(out).toMatchObject({ dryRun: true, wouldCall: `POST /v1/registrar/orders/${ORDER_ID}/checkout` });
    expect(api.writes()).toHaveLength(0);

    api.on(`GET /v1/registrar/orders/${ORDER_ID}`, () =>
      domainOrder({ items: [{ id: "i-1", kind: "DOMAIN_ORDER_ITEM_KIND_REGISTER", domainName: DOMAIN, autoRenew: true }] }),
    );
    const refused = await run(rw(api, { dryRun: true }), "noderings_checkout_domain_order", pay);
    expect(refused.error).toMatch(/consent/);
  });

  it("asks for approval with a money warning", () => {
    const approval = nodeRingsToolApproval(rw(fakeApi()));
    expect(approval.noderings_checkout_domain_order?.reason).toMatch(/spends money/);
    expect(approval.noderings_create_domain_order?.reason).toMatch(/Nothing is charged/);
  });
});

describe("domain management", () => {
  it("noderings_set_domain_nameservers", async () => {
    const api = fakeApi();
    await run(rw(api), "noderings_set_domain_nameservers", { name: DOMAIN, useNodeRingsDns: true, confirm: true });
    expect(api.writes()).toMatchObject([
      { method: "PUT", path: `/v1/registrar/domains/${DOMAIN}/nameservers`, body: { nsMode: "DOMAIN_NS_MODE_NODERINGS" } },
    ]);
    const both = await run(rw(api), "noderings_set_domain_nameservers", {
      name: DOMAIN,
      useNodeRingsDns: true,
      nameservers: ["a.example.net", "b.example.net"],
      confirm: true,
    });
    expect(both.error).toMatch(/either/);
    const neither = await run(rw(api), "noderings_set_domain_nameservers", { name: DOMAIN, confirm: true });
    expect(neither.error).toMatch(/either/);
    expect(api.writes()).toHaveLength(1);
  });

  it("noderings_set_domain_auto_renew needs MIT consent to turn on", async () => {
    const api = fakeApi();
    const refused = await run(rw(api), "noderings_set_domain_auto_renew", { name: DOMAIN, autoRenew: true, confirm: true });
    expect(refused.error).toMatch(/mitConsent=true/);
    expect(api.requests).toHaveLength(0);
    await run(rw(api), "noderings_set_domain_auto_renew", { name: DOMAIN, autoRenew: true, mitConsent: true, confirm: true });
    await run(rw(api), "noderings_set_domain_auto_renew", { name: DOMAIN, autoRenew: false, confirm: true });
    expect(api.writes().map((r) => r.body)).toEqual([{ autoRenew: true, mitConsent: true }, { autoRenew: false }]);
  });

  it("noderings_set_domain_transfer_lock locks, and unlocking returns the portal link", async () => {
    const api = fakeApi();
    const out = await run(rw(api), "noderings_set_domain_transfer_lock", { name: DOMAIN, locked: true, confirm: true });
    expect(out.domain.transferLock).toBe(true);
    expect(api.writes()).toMatchObject([{ method: "PUT", body: { locked: true } }]);
    const unlock = await run(rw(api), "noderings_set_domain_transfer_lock", { name: DOMAIN, locked: false, confirm: true });
    expect(unlock.error).toContain(`https://noderings.com/organization/domains/${DOMAIN}`);
    expect(api.writes()).toHaveLength(1);
  });

  it("noderings_set_domain_dnssec", async () => {
    const api = fakeApi();
    const off = await run(rw(api), "noderings_set_domain_dnssec", { name: DOMAIN, mode: "off", confirm: false });
    expect(off.error).toMatch(/cannot be undone/);
    const custom = await run(rw(api), "noderings_set_domain_dnssec", { name: DOMAIN, mode: "custom", confirm: true });
    expect(custom.error).toMatch(/needs dnskeys or dsRecords/);
    const extra = await run(rw(api), "noderings_set_domain_dnssec", {
      name: DOMAIN,
      mode: "managed",
      dsRecords: [{ keyTag: 1, algorithm: 13, digestType: 2, digest: "ab" }],
      confirm: true,
    });
    expect(extra.error).toMatch(/only for mode=custom/);
    expect(api.requests).toHaveLength(0);
    const ok = await run(rw(api), "noderings_set_domain_dnssec", {
      name: DOMAIN,
      mode: "custom",
      dsRecords: [{ keyTag: 1, algorithm: 13, digestType: 2, digest: "ab" }],
      confirm: true,
    });
    expect(api.writes()[0]!.body).toEqual({
      mode: "DOMAIN_DNSSEC_MODE_CUSTOM",
      dsRecords: [{ keyTag: 1, algorithm: 13, digestType: 2, digest: "ab" }],
    });
    expect(ok.domain.dnssec).toBe("pending");
  });

  it("REAUTH_REQUIRED points the user at the portal", async () => {
    const api = fakeApi();
    api.on(`PUT /v1/registrar/domains/${DOMAIN}/lock`, () => apiError(400, 9, "Sign in again.", "REAUTH_REQUIRED"));
    const out = await run(rw(api), "noderings_set_domain_transfer_lock", { name: DOMAIN, locked: true, confirm: true });
    expect(out.error).toMatch(/sign in again.*NodeRings portal/);
  });

  it("REQUIRES_PORTAL_VERIFICATION elsewhere is an error with the link", async () => {
    const api = fakeApi();
    api.on(`PUT /v1/registrar/domains/${DOMAIN}/auto-renew`, () =>
      apiError(400, 9, "Verify the card.", "REQUIRES_PORTAL_VERIFICATION", { portal_url: "https://noderings.com/x" }),
    );
    const out = await run(rw(api), "noderings_set_domain_auto_renew", { name: DOMAIN, autoRenew: false, confirm: true });
    expect(out.error).toMatch(/3-D Secure.*https:\/\/noderings.com\/x/);
  });

  it("there is no auth-code tool", () => {
    const names = Object.keys(fakeApi().tools({ mode: "read-write", allowDestructive: true }));
    expect(names.filter((n) => /auth.?code/.test(n))).toEqual([]);
  });
});
