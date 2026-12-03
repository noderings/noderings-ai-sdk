// SDK errors -> `{ error: "NodeRings error: ..." }` tool results a model can act on.
// Messages never contain the token, request headers or request bodies.
import {
  APIConnectionError,
  APIError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  InternalServerError,
  NodeRingsError,
  NotFoundError,
  PermissionDeniedError,
  QuotaExceededError,
  RateLimitError,
  WaitTimeoutError,
} from "noderings";

export const PREFIX = "NodeRings error: ";

export const MSG_AUTH = "The NodeRings token is missing, invalid or expired. Set NODERINGS_TOKEN to a service-account token on the server.";
export const MSG_NOT_FOUND = "Not found. List the resources first; do not guess ids.";
export const MSG_BUSY = "Another operation on this resource is still running. Wait and try again.";
export const MSG_RATE = "NodeRings is rate-limiting requests. Wait a minute before retrying.";
export const MSG_DOWN = "NodeRings is not reachable right now. Try again later.";

/** A safety check stopped the call before any write request was sent. */
export class RefusedError extends Error {
  override name = "RefusedError";
}

/** True for a cancelled generation (rethrown, not turned into a tool result). */
export function isAbort(err: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted) return true;
  return err instanceof Error && err.name === "AbortError";
}

export function messageFor(err: unknown): string {
  return PREFIX + body(err);
}

/** Registrar ErrorInfo reasons that only the user can resolve, in the portal. */
function portalReason(err: unknown): string | undefined {
  if (!(err instanceof APIError)) return undefined;
  for (const d of err.details) {
    if (d.reason === "REAUTH_REQUIRED") {
      return "This change needs the user to sign in again, which an agent cannot do. Ask the user to make it in the NodeRings portal (https://noderings.com/organization/domains).";
    }
    if (d.reason === "REQUIRES_PORTAL_VERIFICATION") {
      const url = d.metadata?.portal_url || "https://noderings.com";
      return `The card needs 3-D Secure verification. The user must finish this in the NodeRings portal: ${url}`;
    }
  }
  return undefined;
}

function body(err: unknown): string {
  if (err instanceof RefusedError) return err.message;
  const portal = portalReason(err);
  if (portal) return portal;
  if (err instanceof AuthenticationError) return MSG_AUTH;
  if (err instanceof PermissionDeniedError) {
    return `The service account lacks permission for this action (${err.reason || err.code}).`;
  }
  if (err instanceof NotFoundError) return MSG_NOT_FOUND;
  if (err instanceof QuotaExceededError) return `A plan limit was reached (${err.reason || "LIMIT_REACHED"}).`;
  if (err instanceof ConflictError || (err instanceof APIError && err.isBusy)) return MSG_BUSY;
  if (err instanceof RateLimitError) return MSG_RATE;
  if (err instanceof BadRequestError) return err.apiMessage.trim() || "The request was rejected as invalid.";
  if (err instanceof InternalServerError || err instanceof APIConnectionError) return MSG_DOWN;
  if (err instanceof APIError) return err.apiMessage.trim() || `The request failed (HTTP ${err.status}).`;
  if (err instanceof WaitTimeoutError) {
    return `The VM was created but did not start in time. Its id is ${err.last?.id ?? "unknown"}; check it with noderings_get_virtual_machine.`;
  }
  // Thrown by the SDK client when no token is configured.
  if (err instanceof Error && /token is required/.test(err.message)) return MSG_AUTH;
  if (err instanceof NodeRingsError) return MSG_DOWN;
  return "Unexpected error.";
}
