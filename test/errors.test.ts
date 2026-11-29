import { APIConnectionError, NodeRingsError } from "noderings";
import { describe, expect, it } from "vitest";
import { messageFor } from "../src/errors.js";
import { apiError, fakeApi, run, VM_ID } from "./fake-api.js";

const get = async (reply: () => Response) => {
  const api = fakeApi();
  api.on(`GET /v1/virtual-machines/${VM_ID}`, reply);
  return (await run(api.tools(), "noderings_get_virtual_machine", { vmId: VM_ID })).error as string;
};

describe("errors become tool results", () => {
  it.each([
    [
      401,
      16,
      "bad token",
      "",
      "The NodeRings token is missing, invalid or expired. Set NODERINGS_TOKEN to a service-account token on the server.",
    ],
    [403, 7, "denied", "MISSING_PERMISSION", "The service account lacks permission for this action (MISSING_PERMISSION)."],
    [404, 5, "vm not found", "", "Not found. List the resources first; do not guess ids."],
    [409, 6, "exists", "", "Another operation on this resource is still running. Wait and try again."],
    [400, 9, "operation in progress", "", "Another operation on this resource is still running. Wait and try again."],
    [429, 8, "quota", "VM_LIMIT_REACHED", "A plan limit was reached (VM_LIMIT_REACHED)."],
    [429, 8, "slow down", "", "NodeRings is rate-limiting requests. Wait a minute before retrying."],
    [400, 3, "hostname is invalid", "", "hostname is invalid"],
    [400, 3, "  ", "", "The request was rejected as invalid."],
    [500, 13, "boom", "", "NodeRings is not reachable right now. Try again later."],
    [418, 2, "teapot", "", "teapot"],
    [418, 2, "", "", "The request failed (HTTP 418)."],
  ])("HTTP %i (%s)", async (status, code, message, reason, expected) => {
    expect(await get(() => apiError(status, code, message, reason))).toBe(`NodeRings error: ${expected}`);
  });

  it("permission denied without a reason shows the code", async () => {
    expect(await get(() => apiError(403, 7, "denied"))).toMatch(/\(.+\)\.$/);
  });

  it("connection errors", () => {
    expect(messageFor(new APIConnectionError("dns"))).toBe("NodeRings error: NodeRings is not reachable right now. Try again later.");
    expect(messageFor(new NodeRingsError("x"))).toBe("NodeRings error: NodeRings is not reachable right now. Try again later.");
    expect(messageFor(new Error("noderings: a token is required: pass { token } or set NODERINGS_TOKEN"))).toMatch(/token is missing/);
    expect(messageFor("weird")).toBe("NodeRings error: Unexpected error.");
  });

  it("a missing token is reported, not thrown", async () => {
    const saved = process.env.NODERINGS_TOKEN;
    delete process.env.NODERINGS_TOKEN;
    try {
      const { nodeRingsTools } = await import("../src/index.js");
      const out = await run(nodeRingsTools(), "noderings_get_account", {});
      expect(out.error).toMatch(/token is missing/);
    } finally {
      if (saved !== undefined) process.env.NODERINGS_TOKEN = saved;
    }
  });

  it("messages never contain the token", async () => {
    const msg = await get(() => apiError(401, 16, "token test is invalid"));
    expect(msg).not.toContain("test is invalid");
  });
});
