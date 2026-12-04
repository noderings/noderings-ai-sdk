// Compact, stable JSON summaries of SDK objects for tool output.
//
// Rules: camelCase keys, no undefined/null/empty-string noise, enum values shortened to lower-case
// words (OPERATION_STATUS_STARTED -> "started"), unknown enum values kept as they are, and lists
// capped by the caller. Tokens, public key bodies and console URLs are never included.
import type {
  DistroCatalogEntry,
  DNSRecord,
  DNSZone,
  GetMarketplacePlanResponse,
  MarketplaceSearchPlanPriceSummary,
  MarketplaceSearchResult,
  Organization,
  PlanPrice,
  PlanRegion,
  ProviderInfo,
  Snapshot,
  SSHKey,
  VirtualMachine,
} from "noderings";
import type {
  DomainContact,
  DomainEvent,
  DomainOrder,
  DomainOrderQuote,
  DomainSearchResult,
  RegisteredDomain,
  TldPrice,
} from "./registrar.js";

const ENUM_PREFIXES = [
  "DOMAIN_AVAILABILITY_",
  "REGISTERED_DOMAIN_STATE_",
  "DOMAIN_HOLD_",
  "DOMAIN_NS_MODE_",
  "DOMAIN_DNSSEC_MODE_",
  "DOMAIN_DNSSEC_STATUS_",
  "DOMAIN_VERIFICATION_STATUS_",
  "DOMAIN_TRANSFER_OUT_STATE_",
  "DOMAIN_ORDER_ITEM_KIND_",
  "DOMAIN_ORDER_ITEM_STAGE_",
  "DOMAIN_ORDER_ITEM_STATE_",
  "DOMAIN_ORDER_STATE_",
  "DOMAIN_EVENT_KIND_",
  "OPERATION_STATUS_",
  "BILLING_TYPE_",
  "BILLING_PERIOD_",
  "PRICING_MODEL_",
  "PRODUCT_TYPE_",
  "SNAPSHOT_OPERATION_STATUS_",
  "SNAPSHOT_STATUS_",
  "RESTORE_STATUS_",
  "REINSTALL_STATUS_",
  "DNS_ZONE_STATE_",
  "DNSSEC_MODE_",
  "ORGANIZATION_TYPE_",
  "STATUS_",
];

/** `OPERATION_STATUS_STARTED` -> `started`; `*_UNSPECIFIED` and empty -> `undefined`. */
export function enumWord(value: string | undefined): string | undefined {
  if (!value || value.endsWith("UNSPECIFIED")) return undefined;
  for (const prefix of ENUM_PREFIXES) {
    if (value.startsWith(prefix)) return value.slice(prefix.length).toLowerCase();
  }
  return value;
}

/** `"9.000000"` -> `"9"`, `"0.015000"` -> `"0.015"`. Non-numbers are kept. */
export function amount(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (!/^-?\d+(\.\d+)?$/.test(value.trim())) return value;
  let s = value.trim();
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s;
}

function nonzero(value: string | undefined): string | undefined {
  const a = amount(value);
  return a === undefined || /^-?0+(\.0+)?$/.test(a) ? undefined : a;
}

/** Timestamps; the zero time (`0001-01-01...`) becomes `undefined`. */
export function ts(value: string | undefined): string | undefined {
  if (!value || value.startsWith("0001-")) return undefined;
  return value;
}

/** Drop `undefined`, `null` and `""` values from objects, recursively. */
export function clean<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => clean(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined || v === null || v === "") continue;
      out[k] = clean(v);
    }
    return out as T;
  }
  return value;
}

/** `{ [key]: items.slice(0, limit), total, truncated }`. */
export function capped<T>(key: string, items: T[], limit: number, total = items.length): Record<string, unknown> {
  const rows = items.slice(0, limit);
  return { [key]: rows, total, truncated: total > rows.length };
}

// --- marketplace ----------------------------------------------------------------------------

function priceSummary(p: MarketplaceSearchPlanPriceSummary | undefined) {
  if (!p) return undefined;
  return { amount: amount(p.unitAmount), currency: p.currency, unit: p.unitName, billingPeriod: enumWord(p.billingPeriod) };
}

function planPrice(p: PlanPrice) {
  return {
    amount: amount(p.unitAmount),
    currency: p.currency,
    unit: p.unitName,
    metric: p.metricName,
    billingPeriod: enumWord(p.billingPeriod),
    pricingModel: enumWord(p.pricingModel),
    minimumCharge: nonzero(p.minimumCharge),
    maximumCharge: nonzero(p.maximumCharge),
  };
}

/** The plan's own price: the first non-zero price that is not an add-on, else the first one. */
function mainPrice(prices: PlanPrice[] | undefined) {
  const all = prices ?? [];
  const own = all.filter((p) => p.productType !== "PRODUCT_TYPE_ADDON");
  const list = own.length ? own : all;
  const first = list.find((p) => nonzero(p.unitAmount)) ?? list[0];
  return first ? planPrice(first) : undefined;
}

function regions(r: PlanRegion[] | undefined) {
  return (r ?? []).map((x) => ({ regionId: x.regionId, city: x.city, country: x.country }));
}

export function searchResult(r: MarketplaceSearchResult) {
  return {
    planId: r.planId,
    regionId: r.regionId,
    planCode: r.planCode,
    provider: r.organizationName,
    city: r.regionCity,
    country: r.regionCountry,
    vcpus: r.vcpus,
    ramGb: r.ramGb,
    diskGb: r.diskGb,
    billingType: enumWord(r.billingType),
    price: priceSummary(r.planPrice),
    rating: r.rating || undefined,
    reviews: r.totalReviews || undefined,
  };
}

export function plan(p: GetMarketplacePlanResponse) {
  return {
    planId: p.planId,
    planCode: p.planCode,
    provider: p.organizationName,
    vcpus: p.vcpus,
    ramGb: p.ramGb,
    diskGb: p.diskGb,
    billingType: enumWord(p.billingType),
    price: mainPrice(p.planPrices),
    prices: (p.planPrices ?? []).map(planPrice),
    rating: p.rating || undefined,
    reviews: p.totalReviews || undefined,
    regions: regions(p.planRegions),
  };
}

export function provider(p: ProviderInfo) {
  return {
    provider: p.organizationName,
    planId: p.planId,
    price: mainPrice(p.planPrices),
    rating: p.rating || undefined,
    reviews: p.totalReviews || undefined,
    ipv6Available: p.ipv6AvailableInFilteredRegion,
    hasCapacity: p.hasCapacityInFilteredRegion,
    ddosProtection: p.ddosProvider || undefined,
    regions: regions(p.planRegions),
  };
}

// --- catalog, keys, account -----------------------------------------------------------------

export function distro(d: DistroCatalogEntry) {
  return { distro: d.distro, label: d.label, family: d.family, version: d.version, default: d.isDefault || undefined };
}

/** The public key body is deliberately left out. */
export function sshKey(k: SSHKey) {
  return { id: k.id, name: k.name, type: k.keyType, fingerprint: k.fingerprint, created: ts(k.timestamps?.createTime) };
}

export function organization(o: Organization | undefined) {
  return { id: o?.id, name: o?.name, type: enumWord(o?.type), verified: o?.isVerified };
}

// --- virtual machines ----------------------------------------------------------------------

export function virtualMachine(vm: VirtualMachine, detail = false) {
  const out: Record<string, unknown> = {
    id: vm.id,
    hostname: vm.hostname,
    status: enumWord(vm.operationStatus),
    provider: vm.providerName,
    city: vm.regionCity,
    country: vm.regionCountry,
    planCode: vm.planCode,
    vcpus: vm.cpu || undefined,
    memoryMb: vm.memory || undefined,
    ipv4: vm.ipv4,
    ipv6: vm.ipv6,
    tags: vm.tags ?? [],
    created: ts(vm.createTime),
  };
  if (detail) {
    Object.assign(out, {
      planId: vm.planId,
      regionId: vm.regionId,
      storageMb: vm.storage || undefined,
      distro: vm.distro && vm.distro !== "DISTRO_UNSPECIFIED" ? vm.distro : undefined,
      billingType: enumWord(vm.planBillingType),
      additionalIpv4: vm.additionalIpv4?.length ? vm.additionalIpv4.map((a) => a.ipAddress) : undefined,
      instantApp: vm.instantAppName || undefined,
      reinstallStatus: enumWord(vm.reinstallStatus),
      backupsEnabled: vm.hasActiveBackupSubscription,
      complianceHold: vm.complianceHeld || undefined,
      updated: ts(vm.updateTime),
    });
  }
  return out;
}

export function snapshot(s: Snapshot) {
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    status: enumWord(s.operationStatus),
    state: enumWord(s.snapshotStatus),
    created: ts(s.createdAt) ?? ts(s.timestamps?.createTime),
  };
}

// --- DNS ------------------------------------------------------------------------------------

export function dnsZone(z: DNSZone) {
  return {
    id: z.id,
    name: z.name,
    state: enumWord(z.state),
    nameservers: z.assignedNameservers ?? [],
    delegationOk: z.delegationOk,
    geoEnabled: z.geoEnabled || undefined,
  };
}

export function dnsRecord(r: DNSRecord) {
  return { name: r.name, type: r.type, ttl: r.ttl, values: r.rdata ?? [], system: r.system || undefined };
}

// --- domains (registrar) --------------------------------------------------------------------

export function domainSearchResult(r: DomainSearchResult) {
  return {
    name: r.name,
    availability: enumWord(r.availability),
    currency: r.currency,
    firstYearPrice: amount(r.firstYearPrice),
    renewalPrice: amount(r.renewalPrice),
    promotion: r.isPromotion || undefined,
    priceGapWarning: r.priceGapWarning || undefined,
    eligibilityNote: r.eligibilityNote,
    ownedByCaller: r.ownedByCaller || undefined,
    reason: r.reason,
  };
}

export function tldPrice(t: TldPrice) {
  return {
    tld: t.tld,
    currency: t.currency,
    registerPrice: amount(t.registerPrice),
    renewPrice: amount(t.renewPrice),
    transferPrice: amount(t.transferPrice),
    restorePrice: amount(t.restorePrice),
    privacyPrice: nonzero(t.privacyPrice),
    promotion: t.isPromotion || undefined,
    featured: t.featured || undefined,
    eligibilityNote: t.eligibilityNote,
  };
}

/** Contact summary: no phone, street or extension data. */
export function domainContact(c: DomainContact) {
  return {
    id: c.id,
    label: c.label,
    name: [c.firstName, c.lastName].filter(Boolean).join(" ") || undefined,
    organization: c.organization,
    country: c.country,
    email: c.email,
    isDefault: c.isDefault || undefined,
    emailVerified: c.emailVerified,
  };
}

export function registeredDomain(d: RegisteredDomain, detail = false) {
  const out: Record<string, unknown> = {
    name: d.name,
    state: enumWord(d.state),
    holds: d.holds?.length ? d.holds.map(enumWord) : undefined,
    expiresAt: ts(d.expiresAt),
    renewBy: ts(d.renewBy),
    autoRenew: d.autoRenew,
    transferLock: d.transferLock,
    whoisPrivacy: d.whoisPrivacy,
    dns: enumWord(d.nsMode),
    nameservers: d.nameservers ?? [],
    dnssec: enumWord(d.dnssec?.status),
    registrant: d.registrantDisplayName,
    verification: enumWord(d.verification?.status),
    operationPending: d.operationPending || undefined,
  };
  if (detail) {
    Object.assign(out, {
      registrar: d.registrarName,
      registeredAt: ts(d.registeredAt),
      transferLockUntil: ts(d.transferLockUntil),
      dnsZoneId: d.dnsZoneId,
      dnssecMode: enumWord(d.dnssec?.mode),
      dnssecAllowed: d.dnssec?.allowed,
      verificationDeadline: ts(d.verification?.deadline),
      renewal: d.renewal
        ? {
            currency: d.renewal.currency,
            pricePerYear: amount(d.renewal.renewalPrice),
            privacyPerYear: nonzero(d.renewal.privacyPrice),
            nextAttemptAt: ts(d.renewal.nextAttemptAt),
            restorePrice: amount(d.renewal.restorePrice),
            maxExtendYears: d.renewal.maxExtendYears,
          }
        : undefined,
      transferOut: enumWord(d.transferOut?.state) === "none" ? undefined : enumWord(d.transferOut?.state),
    });
  }
  return out;
}

export function domainOrder(o: DomainOrder) {
  return {
    id: o.id,
    state: enumWord(o.state),
    currency: o.currency,
    subtotal: amount(o.subtotal),
    taxAmount: amount(o.taxAmount),
    total: amount(o.total),
    items: (o.items ?? []).map((i) => ({
      id: i.id,
      kind: enumWord(i.kind),
      domainName: i.domainName,
      years: i.years,
      price: amount(i.sellPrice),
      privacyPrice: nonzero(i.privacyPrice),
      renewalPrice: amount(i.renewalPrice),
      lineTotal: amount(i.lineTotal),
      state: enumWord(i.state),
      stage: enumWord(i.stage),
      unavailableReason: i.unavailableReason,
      failureMessage: i.failureMessage,
    })),
    failureMessage: o.failureMessage,
    completedAt: ts(o.completedAt),
  };
}

export function domainQuote(q: DomainOrderQuote, siteUrl: string) {
  const terms = q.termsUrl?.startsWith("/") ? siteUrl + q.termsUrl : q.termsUrl;
  return {
    orderId: q.orderId,
    state: enumWord(q.state),
    currency: q.currency,
    lines: (q.lines ?? []).map((l) => ({
      domainName: l.domainName,
      kind: enumWord(l.kind),
      years: l.years,
      subtotal: amount(l.subtotal),
      taxAmount: amount(l.taxAmount),
      total: amount(l.total),
      renewalPricePerYear: amount(l.renewalPrice),
      available: l.available,
      unavailableReason: l.unavailableReason,
      priceChanged: l.priceChanged || undefined,
    })),
    subtotal: amount(q.subtotal),
    taxAmount: amount(q.taxAmount),
    total: amount(q.total),
    quoteExpiresAt: ts(q.quoteExpiresAt),
    termsVersion: q.termsVersion,
    termsUrl: terms,
    mitConsentRequired: q.mitConsentRequired ?? false,
    mitConsentText: q.mitConsentText,
    taxRequiresAddress: q.taxRequiresAddress || undefined,
    billingCountryConfirmationRequired: q.billingCountryConfirmationRequired || undefined,
  };
}

/** Event summary; the actor's IP address is left out. */
export function domainEvent(e: DomainEvent) {
  return { kind: enumWord(e.kind), summary: e.summary, actor: e.actorName, at: ts(e.createTime) };
}
