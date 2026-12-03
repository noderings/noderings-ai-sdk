import { APIError } from "noderings";
import { z } from "zod/v4";
import { defineTool, type ToolContext } from "../define.js";
import { RefusedError } from "../errors.js";
import * as f from "../format.js";
import {
  type CheckoutDomainOrderResponse,
  checkoutPortalUrl,
  type DomainContact,
  type DomainEvent,
  type DomainOrder,
  type DomainOrderQuote,
  type DomainSearchResult,
  domainPath,
  domainPortalUrl,
  normalizeDomain,
  type RegisteredDomain,
  registrar,
  SITE_URL,
  type TldPrice,
} from "../registrar.js";
import { dryRun, requireConfirm } from "../safety.js";
import { confirm, confirmExplicit, id } from "./common.js";

const domainName = z
  .string()
  .min(3)
  .max(253)
  .regex(/^[^\s/?#@:]+$/)
  .describe("Domain name, for example example.com.");
const tldField = z
  .string()
  .min(2)
  .max(63)
  .regex(/^\.?[a-z0-9-]+(\.[a-z0-9-]+)*$/i)
  .describe("TLD without the leading dot, for example com or co.uk.");
const nameserver = z
  .string()
  .min(3)
  .max(253)
  .regex(/^[^\s/?#@:]+$/);
const years = z.number().int().min(1).max(10);
const orderId = id("Domain order id, from noderings_create_domain_order or noderings_renew_domain.");

const NEXT_QUOTE =
  "Nothing is charged yet. Show the user the total (with tax), the renewal price and the terms (termsUrl); if mitConsentRequired, also show mitConsentText. Only after they accept, call noderings_checkout_domain_order with acceptTermsVersion=termsVersion, expectedTotal=total and mitConsent.";

async function quote(ctx: ToolContext, order: DomainOrder): Promise<Record<string, unknown>> {
  const q = await registrar<DomainOrderQuote>(ctx, "POST", `/orders/${encodeURIComponent(order.id ?? "")}/price`, { body: {} });
  const out: Record<string, unknown> = { order: f.domainOrder(order), quote: f.domainQuote(q, SITE_URL), next: NEXT_QUOTE };
  if (q.taxRequiresAddress || q.billingCountryConfirmationRequired) {
    out.next = `The billing address or country needs to be confirmed first. The user must finish this order in the NodeRings portal: ${checkoutPortalUrl(order.id ?? "")}`;
  }
  return out;
}

// --- read -----------------------------------------------------------------------------------

export const searchDomains = defineTool({
  name: "noderings_search_domains",
  kind: "read",
  description:
    "Find domain names to register and their prices. Extract up to 5 short keywords or names from what the user said (for example 'evergreen coffee' or 'evergreencoffee.com') and pass them as keywords; each is searched on the featured TLDs (or on tlds). Returns availability, first-year price and renewal price per name. Prices are tax exclusive.",
  inputSchema: z.object({
    keywords: z
      .array(z.string().trim().min(1).max(253))
      .min(1)
      .max(5)
      .describe("Names (evergreencoffee.com), labels (evergreencoffee) or short keyword phrases (evergreen coffee)."),
    tlds: z.array(tldField).max(20).optional().describe("Only these TLDs, without the dot. Default: the featured TLDs."),
    includeSuggestions: z.boolean().optional().describe("Also return the registrar's name suggestions. Default false."),
  }),
  async run(input, ctx) {
    const max = ctx.options.maxListItems;
    const tlds = input.tlds?.map((t) => t.toLowerCase().replace(/^\./, ""));
    const seen = new Map<string, DomainSearchResult>();
    // One search per keyword, in sequence (the search endpoint is rate-limited).
    for (const query of input.keywords) {
      const res = await registrar<{ results?: DomainSearchResult[] }>(ctx, "POST", "/search", {
        body: { query, ...(tlds?.length ? { tlds } : {}), ...(input.includeSuggestions ? { includeSuggestions: true } : {}) },
      });
      for (const r of res.results ?? []) {
        if (r.name && !seen.has(r.name)) seen.set(r.name, r);
      }
    }
    const rows = [...seen.values()].map(f.domainSearchResult);
    return {
      ...f.capped("domains", rows, max),
      next: "Prices are tax exclusive. To buy, use noderings_create_domain_order with the names the user picked.",
    };
  },
});

export const checkDomains = defineTool({
  name: "noderings_check_domains",
  kind: "read",
  description: "Live availability and prices of exact domain names (up to 25), for example before ordering.",
  inputSchema: z.object({ names: z.array(domainName).min(1).max(25).describe("Full domain names.") }),
  async run(input, ctx) {
    const res = await registrar<{ results?: DomainSearchResult[] }>(ctx, "POST", "/check", {
      body: { names: input.names.map(normalizeDomain) },
    });
    return { domains: (res.results ?? []).map(f.domainSearchResult) };
  },
});

export const listTldPrices = defineTool({
  name: "noderings_list_tld_prices",
  kind: "read",
  description: "Price list per TLD: registration, renewal, transfer and restore per year (tax exclusive).",
  inputSchema: z.object({
    featuredOnly: z.boolean().optional().describe("Only the featured TLDs. Default false."),
    tlds: z.array(tldField).max(50).optional().describe("Only these TLDs, without the dot."),
  }),
  async run(input, ctx) {
    const max = ctx.options.maxListItems;
    const want = input.tlds?.length ? new Set(input.tlds.map((t) => t.toLowerCase().replace(/^\./, ""))) : undefined;
    const res = await registrar<{ tlds?: TldPrice[]; totalCount?: number }>(ctx, "GET", "/tlds", {
      query: { ...(input.featuredOnly ? { featuredOnly: true } : {}), page: 0, pageSize: want ? 1000 : max },
    });
    let rows = res.tlds ?? [];
    if (want) rows = rows.filter((t) => want.has((t.tld ?? "").toLowerCase()));
    const total = want ? rows.length : Math.max(res.totalCount ?? rows.length, rows.length);
    return f.capped("tlds", rows.map(f.tldPrice), max, total);
  },
});

export const listDomains = defineTool({
  name: "noderings_list_domains",
  kind: "read",
  description: "List the domains the organization registered at NodeRings, with state, expiry, auto-renew and nameservers.",
  inputSchema: z.object({
    search: z.string().min(1).max(253).optional().describe("Only names containing this text."),
    expiringSoon: z.boolean().optional().describe("Only domains to renew within 30 days."),
    needsAttention: z.boolean().optional().describe("Only domains with a hold, pending verification, failed renewal or transfer out."),
  }),
  async run(input, ctx) {
    const max = ctx.options.maxListItems;
    const res = await registrar<{ domains?: RegisteredDomain[]; totalCount?: number }>(ctx, "GET", "/domains", {
      query: {
        ...(input.search ? { search: input.search } : {}),
        ...(input.expiringSoon ? { expiringSoon: true } : {}),
        ...(input.needsAttention ? { needsAttention: true } : {}),
        page: 0,
        pageSize: Math.min(max, 100),
      },
    });
    const rows = (res.domains ?? []).map((d) => f.registeredDomain(d));
    return f.capped("domains", rows, max, Math.max(res.totalCount ?? rows.length, rows.length));
  },
});

export const getDomain = defineTool({
  name: "noderings_get_domain",
  kind: "read",
  description: "One registered domain: state, holds, expiry, renewal price, auto-renew, transfer lock, nameservers and DNSSEC.",
  inputSchema: z.object({ name: domainName }),
  async run(input, ctx) {
    const d = await registrar<RegisteredDomain>(ctx, "GET", domainPath(input.name));
    return { domain: f.registeredDomain(d, true) };
  },
});

export const listDomainEvents = defineTool({
  name: "noderings_list_domain_events",
  kind: "read",
  description: "Activity log of a registered domain (registrations, renewals, nameserver, DNSSEC and lock changes), newest first.",
  inputSchema: z.object({ name: domainName }),
  async run(input, ctx) {
    const max = ctx.options.maxListItems;
    const res = await registrar<{ events?: DomainEvent[]; totalCount?: number }>(ctx, "GET", domainPath(input.name, "/events"), {
      query: { page: 0, pageSize: Math.min(max, 100) },
    });
    const rows = (res.events ?? []).map(f.domainEvent);
    return f.capped("events", rows, max, Math.max(res.totalCount ?? rows.length, rows.length));
  },
});

export const listDomainContacts = defineTool({
  name: "noderings_list_domain_contacts",
  kind: "read",
  description:
    "Registrant contacts saved for domain registrations (id, label, name, organization, country, email). Use an id as contactId.",
  inputSchema: z.object({ search: z.string().min(1).max(255).optional().describe("Only contacts matching this text.") }),
  async run(input, ctx) {
    const max = ctx.options.maxListItems;
    const res = await registrar<{ contacts?: DomainContact[]; totalCount?: number }>(ctx, "GET", "/contacts", {
      query: { ...(input.search ? { search: input.search } : {}), page: 0, pageSize: Math.min(max, 100) },
    });
    const rows = (res.contacts ?? []).map(f.domainContact);
    return f.capped("contacts", rows, max, Math.max(res.totalCount ?? rows.length, rows.length));
  },
});

export const getDomainOrder = defineTool({
  name: "noderings_get_domain_order",
  kind: "read",
  description:
    "A domain order with its state and the progress of each domain. Poll it after checkout until the state is completed or failed.",
  inputSchema: z.object({ orderId }),
  async run(input, ctx) {
    const o = await registrar<DomainOrder>(ctx, "GET", `/orders/${encodeURIComponent(input.orderId)}`);
    return { order: f.domainOrder(o) };
  },
});

// --- orders ---------------------------------------------------------------------------------

export const createDomainOrder = defineTool({
  name: "noderings_create_domain_order",
  kind: "write",
  approvalReason: "Creates a domain order and prices it. Nothing is charged until checkout.",
  description:
    "Create an order to register domain names and get the price with tax and the terms to accept. NOTHING IS CHARGED: payment is a separate step (noderings_checkout_domain_order). Omit nameservers to use NodeRings DNS (a DNS zone is created automatically). Set confirm=true only after the user agreed to order these names.",
  inputSchema: z.object({
    names: z.array(domainName).min(1).max(10).describe("Domain names to register."),
    years: years.optional().describe("Registration years for every name (default 1)."),
    autoRenew: z.boolean().optional().describe("Renew automatically with the saved card (needs mitConsent at checkout)."),
    whoisPrivacy: z.boolean().optional().describe("Add WHOIS privacy where the TLD allows it (may cost extra)."),
    contactId: id("Registrant contact id from noderings_list_domain_contacts. Default: the organization's default contact.").optional(),
    nameservers: z.array(nameserver).min(2).max(13).optional().describe("Custom nameservers. Omit to use NodeRings DNS."),
    confirm,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    const custom = !!input.nameservers?.length;
    const body = {
      items: input.names.map((n) => ({
        kind: "DOMAIN_ORDER_ITEM_KIND_REGISTER",
        domainName: normalizeDomain(n),
        years: input.years ?? 1,
        ...(input.autoRenew !== undefined ? { autoRenew: input.autoRenew } : {}),
        ...(input.whoisPrivacy !== undefined ? { whoisPrivacy: input.whoisPrivacy } : {}),
      })),
      idempotencyKey: crypto.randomUUID(),
      ...(input.contactId ? { contactId: input.contactId } : {}),
      nsMode: custom ? "DOMAIN_NS_MODE_CUSTOM" : "DOMAIN_NS_MODE_NODERINGS",
      ...(custom ? { nameservers: input.nameservers!.map(normalizeDomain) } : {}),
    };
    if (ctx.options.dryRun) return dryRun("POST /v1/registrar/orders", body);
    const order = await registrar<DomainOrder>(ctx, "POST", "/orders", { body });
    return quote(ctx, order);
  },
});

export const renewDomain = defineTool({
  name: "noderings_renew_domain",
  kind: "write",
  approvalReason: "Creates a renewal order for a domain. Nothing is charged until checkout.",
  description:
    "Create an order to renew a registered domain for more years and get the price with tax. NOTHING IS CHARGED: payment is a separate step (noderings_checkout_domain_order). Set confirm=true only after the user agreed.",
  inputSchema: z.object({ name: domainName, years: years.describe("Years to add (1-10, up to the 10-year limit)."), confirm }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    const body = { years: input.years, idempotencyKey: crypto.randomUUID() };
    const path = domainPath(input.name, "/renew");
    if (ctx.options.dryRun) return dryRun(`POST /v1/registrar${path}`, body);
    const order = await registrar<DomainOrder>(ctx, "POST", path, { body });
    return quote(ctx, order);
  },
});

/** The organization's default card, or a refusal. */
async function defaultCard(ctx: ToolContext): Promise<string> {
  const res = await ctx
    .client()
    .request<{ paymentMethods?: { id?: string }[] }>(
      "GET",
      "/v1/payment-methods",
      { query: { onlyDefault: true } },
      { signal: ctx.signal },
    );
  const pm = res.paymentMethods?.find((p) => p.id)?.id;
  if (!pm) {
    throw new RefusedError(
      `The organization has no saved card. Domains are paid by card only: the user must add a card in the NodeRings portal (${SITE_URL}) first.`,
    );
  }
  return pm;
}

function portalVerification(err: unknown): string | undefined {
  if (!(err instanceof APIError)) return undefined;
  const d = err.details.find((x) => x.reason === "REQUIRES_PORTAL_VERIFICATION");
  if (!d) return undefined;
  return d.metadata?.portal_url || SITE_URL;
}

export const checkoutDomainOrder = defineTool({
  name: "noderings_checkout_domain_order",
  kind: "write",
  approvalReason: "Charges the organization's saved card for a domain order. This spends money.",
  description:
    "PAY for a domain order with the organization's saved card (card only; account credit and coupons do not apply). THIS SPENDS MONEY. Only after the user saw the total and the terms from noderings_create_domain_order or noderings_renew_domain and explicitly agreed: pass acceptTermsVersion (the termsVersion they accepted), expectedTotal (the total they saw) and mitConsent (true if they agreed to automatic renewal charges). Refuses if the price changed. If the card needs 3-D Secure, returns a portal link where the user finishes the purchase. Set confirm=true only after the user explicitly agreed to pay.",
  inputSchema: z.object({
    orderId,
    acceptTermsVersion: z.string().min(1).max(64).describe("The termsVersion the user accepted."),
    mitConsent: z.boolean().describe("The user agreed to automatic renewal charges (needed when mitConsentRequired)."),
    expectedTotal: z.string().min(1).max(32).describe("The total (with tax) shown to the user, for example 12.10."),
    paymentMethodId: z.string().min(1).max(64).optional().describe("Card to charge. Default: the organization's default card."),
    confirm: confirmExplicit,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm, true);
    const paymentMethodId = input.paymentMethodId ?? (await defaultCard(ctx));
    const path = `/orders/${encodeURIComponent(input.orderId)}`;
    // A real checkout re-prices first (live prices and tax). A dry run sends no POST at all, so it
    // checks against the order as last priced.
    const q: DomainOrderQuote = ctx.options.dryRun
      ? orderAsQuote(await registrar<DomainOrder>(ctx, "GET", path))
      : await registrar<DomainOrderQuote>(ctx, "POST", `${path}/price`, { body: { paymentMethodId } });
    if (f.amount(q.total) !== f.amount(input.expectedTotal.trim())) {
      const total = [f.amount(q.total), q.currency].filter(Boolean).join(" ");
      throw new RefusedError(`The total is now ${total}, not ${input.expectedTotal}. Show the new total to the user and ask again.`);
    }
    if (q.termsVersion && q.termsVersion !== input.acceptTermsVersion) {
      throw new RefusedError(
        `The current terms version is ${q.termsVersion}, not ${input.acceptTermsVersion}. Show the terms to the user and ask them to accept the current version.`,
      );
    }
    if (q.mitConsentRequired && !input.mitConsent) {
      throw new RefusedError(
        "This order turns on automatic renewal, which needs the user's consent to future card charges (mitConsentText). Ask them; call again with mitConsent=true only if they agree, or order without autoRenew.",
      );
    }
    const body = {
      paymentMethodId,
      idempotencyKey: `checkout:${input.orderId}:${paymentMethodId}`,
      acceptTermsVersion: input.acceptTermsVersion,
      mitConsent: input.mitConsent,
    };
    if (ctx.options.dryRun) return dryRun(`POST /v1/registrar${path}/checkout`, body);
    let res: CheckoutDomainOrderResponse;
    try {
      res = await registrar<CheckoutDomainOrderResponse>(ctx, "POST", `${path}/checkout`, { body });
    } catch (err) {
      const portalUrl = portalVerification(err);
      if (portalUrl === undefined) throw err;
      return requiresPortal(portalUrl);
    }
    if (res.requiresAction) return requiresPortal(checkoutPortalUrl(input.orderId));
    return {
      order: f.domainOrder(res.order ?? {}),
      next: "Paid. Registration runs in the background: poll noderings_get_domain_order every few seconds until the state is completed or failed.",
    };
  },
});

function orderAsQuote(o: DomainOrder): DomainOrderQuote {
  return {
    orderId: o.id,
    currency: o.currency,
    total: o.total,
    termsVersion: o.termsVersion,
    mitConsentRequired: (o.items ?? []).some((i) => i.autoRenew),
  };
}

function requiresPortal(portalUrl: string): Record<string, unknown> {
  return {
    status: "requires_portal_verification",
    portalUrl,
    message: "The card needs 3-D Secure; the user must finish this purchase in the NodeRings portal.",
  };
}

// --- management -----------------------------------------------------------------------------

export const setDomainNameservers = defineTool({
  name: "noderings_set_domain_nameservers",
  kind: "write",
  approvalReason: "Changes a domain's nameservers at the registry.",
  description:
    "Point a registered domain at NodeRings DNS (useNodeRingsDns=true) or at custom nameservers (2-13). Wrong nameservers take the domain's website and email offline. Set confirm=true only after the user agreed.",
  inputSchema: z.object({
    name: domainName,
    useNodeRingsDns: z.boolean().optional().describe("Use the NodeRings nameservers."),
    nameservers: z.array(nameserver).min(2).max(13).optional().describe("Custom nameservers, for example ns1.example.net."),
    confirm,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    const custom = !!input.nameservers?.length;
    if (custom === !!input.useNodeRingsDns) {
      throw new RefusedError("Pass either useNodeRingsDns=true or nameservers (2-13 hostnames), not both and not neither.");
    }
    const body = custom
      ? { nsMode: "DOMAIN_NS_MODE_CUSTOM", nameservers: input.nameservers!.map(normalizeDomain) }
      : { nsMode: "DOMAIN_NS_MODE_NODERINGS" };
    const path = domainPath(input.name, "/nameservers");
    if (ctx.options.dryRun) return dryRun(`PUT /v1/registrar${path}`, body);
    const d = await registrar<RegisteredDomain>(ctx, "PUT", path, { body });
    return { domain: f.registeredDomain(d) };
  },
});

export const setDomainAutoRenew = defineTool({
  name: "noderings_set_domain_auto_renew",
  kind: "write",
  approvalReason: "Turns automatic renewal of a domain on or off.",
  description:
    "Turn automatic renewal on or off. On means the saved card is charged before the domain expires: turning it on needs mitConsent=true, the user's consent to those charges. Off means the domain expires unless renewed by hand. Set confirm=true only after the user agreed.",
  inputSchema: z.object({
    name: domainName,
    autoRenew: z.boolean().describe("true to renew automatically, false to stop."),
    mitConsent: z.boolean().optional().describe("The user agreed to automatic renewal charges on the saved card (needed to turn it on)."),
    confirm,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    if (input.autoRenew && input.mitConsent !== true) {
      throw new RefusedError(
        "Turning on auto-renew lets NodeRings charge the saved card for each renewal. Ask the user to agree, then call again with mitConsent=true.",
      );
    }
    const body = input.autoRenew ? { autoRenew: true, mitConsent: true } : { autoRenew: false };
    const path = domainPath(input.name, "/auto-renew");
    if (ctx.options.dryRun) return dryRun(`PUT /v1/registrar${path}`, body);
    const d = await registrar<RegisteredDomain>(ctx, "PUT", path, { body });
    return { domain: f.registeredDomain(d) };
  },
});

export const setDomainTransferLock = defineTool({
  name: "noderings_set_domain_transfer_lock",
  kind: "write",
  approvalReason: "Turns on a domain's transfer lock.",
  description:
    "Turn on the transfer lock of a registered domain (protects it from being transferred away). Unlocking prepares a transfer to another registrar and needs the user to sign in again, so it can only be done in the NodeRings portal; this tool returns the link. Set confirm=true only after the user agreed.",
  inputSchema: z.object({ name: domainName, locked: z.boolean().describe("true to lock. false returns the portal link."), confirm }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    if (!input.locked) {
      throw new RefusedError(
        `Unlocking a domain prepares a transfer away and needs the user to re-authenticate, so it cannot be done here. The user can unlock it in the NodeRings portal: ${domainPortalUrl(normalizeDomain(input.name))}`,
      );
    }
    const body = { locked: true };
    const path = domainPath(input.name, "/lock");
    if (ctx.options.dryRun) return dryRun(`PUT /v1/registrar${path}`, body);
    const d = await registrar<RegisteredDomain>(ctx, "PUT", path, { body });
    return { domain: f.registeredDomain(d) };
  },
});

const DNSSEC_MODE = { off: "DOMAIN_DNSSEC_MODE_OFF", managed: "DOMAIN_DNSSEC_MODE_MANAGED", custom: "DOMAIN_DNSSEC_MODE_CUSTOM" } as const;

export const setDomainDnssec = defineTool({
  name: "noderings_set_domain_dnssec",
  kind: "write",
  approvalReason: "Changes a domain's DNSSEC at the registry.",
  description:
    "Set DNSSEC for a registered domain: managed (NodeRings signs and publishes the keys; needs NodeRings DNS), custom (DNSKEY or DS records from the user's own DNS provider) or off. Wrong keys, or turning DNSSEC off while the parent still has a DS record, make the domain stop resolving. Set confirm=true only after the user agreed; for off, only after they explicitly asked.",
  inputSchema: z.object({
    name: domainName,
    mode: z.enum(["off", "managed", "custom"]).describe("DNSSEC mode."),
    dnskeys: z
      .array(
        z.object({
          flags: z.number().int().min(0).max(65535),
          protocol: z.number().int().min(0).max(255),
          algorithm: z.number().int().min(0).max(255),
          publicKey: z.string().min(1).max(2048),
        }),
      )
      .max(8)
      .optional()
      .describe("custom: DNSKEY records."),
    dsRecords: z
      .array(
        z.object({
          keyTag: z.number().int().min(0).max(65535),
          algorithm: z.number().int().min(0).max(255),
          digestType: z.number().int().min(0).max(255),
          digest: z.string().min(1).max(256),
        }),
      )
      .max(8)
      .optional()
      .describe("custom: DS records, where the TLD accepts them."),
    confirm,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm, input.mode === "off");
    const keys = input.dnskeys ?? [];
    const ds = input.dsRecords ?? [];
    if (input.mode === "custom" && !keys.length && !ds.length) {
      throw new RefusedError("mode=custom needs dnskeys or dsRecords from the user's DNS provider.");
    }
    if (input.mode !== "custom" && (keys.length || ds.length)) {
      throw new RefusedError("dnskeys and dsRecords are only for mode=custom.");
    }
    const body = {
      mode: DNSSEC_MODE[input.mode],
      ...(keys.length ? { dnskeys: keys } : {}),
      ...(ds.length ? { dsRecords: ds } : {}),
    };
    const path = domainPath(input.name, "/dnssec");
    if (ctx.options.dryRun) return dryRun(`PUT /v1/registrar${path}`, body);
    const d = await registrar<RegisteredDomain>(ctx, "PUT", path, { body });
    return { domain: f.registeredDomain(d, true) };
  },
});
