// The domain registrar API (/v1/registrar/...). noderings 0.1.1 has no generated services for it
// yet, so the tools call it through `client.request()` (the SDK's documented escape hatch, with the
// same authentication, retries and errors) and describe the JSON with the interfaces below.
// Switch to the generated `client.domainSearch`, `client.domainOrder`, `client.registeredDomain`
// and `client.domainContact` services once a noderings release includes them.
import type { ToolContext } from "./define.js";

export interface DomainSearchResult {
  name?: string;
  tld?: string;
  availability?: string;
  reason?: string;
  exactMatch?: boolean;
  suggestion?: boolean;
  currency?: string;
  firstYearPrice?: string;
  renewalPrice?: string;
  isPromotion?: boolean;
  priceGapWarning?: boolean;
  eligibilityNote?: string;
  riskNote?: string;
  ownedByCaller?: boolean;
}

export interface TldPrice {
  tld?: string;
  currency?: string;
  registerPrice?: string;
  renewPrice?: string;
  transferPrice?: string;
  restorePrice?: string;
  privacyPrice?: string;
  isPromotion?: boolean;
  featured?: boolean;
  minYears?: number;
  maxYears?: number;
  eligibilityNote?: string;
}

export interface DomainContact {
  id?: string;
  label?: string;
  firstName?: string;
  lastName?: string;
  organization?: string;
  email?: string;
  country?: string;
  isDefault?: boolean;
  emailVerified?: boolean;
}

export interface DomainDnssec {
  mode?: string;
  status?: string;
  dsAtParent?: boolean;
  allowed?: boolean;
}

export interface RegisteredDomain {
  id?: string;
  name?: string;
  state?: string;
  holds?: string[];
  registrarName?: string;
  registeredAt?: string;
  expiresAt?: string;
  renewBy?: string;
  autoRenew?: boolean;
  renewal?: {
    currency?: string;
    renewalPrice?: string;
    privacyPrice?: string;
    nextAttemptAt?: string;
    restorePrice?: string;
    maxExtendYears?: number;
  };
  transferLock?: boolean;
  transferLockUntil?: string;
  whoisPrivacy?: boolean;
  nsMode?: string;
  nameservers?: string[];
  dnsZoneId?: string;
  dnssec?: DomainDnssec;
  verification?: { status?: string; deadline?: string };
  transferOut?: { state?: string; completesAt?: string };
  operationPending?: boolean;
  registrantDisplayName?: string;
}

export interface DomainOrderItem {
  id?: string;
  kind?: string;
  domainName?: string;
  years?: number;
  currency?: string;
  sellPrice?: string;
  privacyPrice?: string;
  renewalPrice?: string;
  taxAmount?: string;
  lineTotal?: string;
  unavailableReason?: string;
  state?: string;
  stage?: string;
  failureMessage?: string;
  autoRenew?: boolean;
}

export interface DomainOrder {
  id?: string;
  state?: string;
  currency?: string;
  subtotal?: string;
  taxAmount?: string;
  total?: string;
  items?: DomainOrderItem[];
  failureMessage?: string;
  termsVersion?: string;
  completedAt?: string;
}

export interface DomainOrderQuote {
  orderId?: string;
  currency?: string;
  lines?: {
    domainName?: string;
    kind?: string;
    years?: number;
    subtotal?: string;
    taxAmount?: string;
    total?: string;
    renewalPrice?: string;
    available?: boolean;
    unavailableReason?: string;
    priceChanged?: boolean;
  }[];
  subtotal?: string;
  taxAmount?: string;
  total?: string;
  quoteExpiresAt?: string;
  taxRequiresAddress?: boolean;
  billingCountryConfirmationRequired?: boolean;
  mitConsentRequired?: boolean;
  termsVersion?: string;
  mitConsentText?: string;
  state?: string;
  termsUrl?: string;
}

export interface CheckoutDomainOrderResponse {
  state?: string;
  order?: DomainOrder;
  requiresAction?: boolean;
  paymentIntentId?: string;
}

export interface DomainEvent {
  kind?: string;
  actorName?: string;
  summary?: string;
  createTime?: string;
}

/** The public site; portal links for steps an agent cannot do (3-D Secure, re-authentication). */
export const SITE_URL = "https://noderings.com";

export function domainPortalUrl(name: string): string {
  return `${SITE_URL}/organization/domains/${encodeURIComponent(name)}`;
}

export function checkoutPortalUrl(orderId: string): string {
  return `${SITE_URL}/domains/checkout/${encodeURIComponent(orderId)}`;
}

/** `example.com.` / ` Example.COM ` -> `example.com`. */
export function normalizeDomain(name: string): string {
  return name.trim().toLowerCase().replace(/\.$/, "");
}

/** One registrar API call through the SDK's raw `request`. */
export function registrar<T>(ctx: ToolContext, method: string, path: string, req: { query?: object; body?: unknown } = {}): Promise<T> {
  return ctx.client().request<T>(method, `/v1/registrar${path}`, req, { signal: ctx.signal });
}

/** `/domains/<name>` with the name escaped. */
export function domainPath(name: string, suffix = ""): string {
  return `/domains/${encodeURIComponent(normalizeDomain(name))}${suffix}`;
}
