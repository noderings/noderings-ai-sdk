// The package runs in Vercel's Edge runtime: the source with its dependencies (noderings, ai and
// zod) bundled and evaluated in @edge-runtime/vm, the VM Vercel uses for edge functions locally,
// with no Node.js APIs.
import { readdirSync, readFileSync } from "node:fs";
import { EdgeVM } from "@edge-runtime/vm";
import { build } from "tsup";
import { beforeAll, describe, expect, it } from "vitest";

let bundle = "";

beforeAll(async () => {
  await build({
    entry: { edge: "src/index.ts" },
    format: ["iife"],
    globalName: "NodeRingsAISDK",
    outDir: "node_modules/.cache/edge-test",
    platform: "browser",
    target: "es2022",
    noExternal: [/.*/],
    silent: true,
    dts: false,
    clean: true,
  });
  bundle = readFileSync("node_modules/.cache/edge-test/edge.global.js", "utf8");
}, 120_000);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(`${dir}/${e.name}`) : e.name.endsWith(".ts") ? [`${dir}/${e.name}`] : [],
  );
}

describe("edge runtime", () => {
  it("uses no Node.js modules", () => {
    for (const f of sources("src")) expect(readFileSync(f, "utf8"), f).not.toMatch(/from "node:|require\(|Buffer\.|process\./);
  });

  it("builds tools and runs them inside EdgeVM", async () => {
    const vm = new EdgeVM();
    const calls: string[] = [];
    vm.context.fakeFetch = async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url}`);
      return new vm.context.Response(
        JSON.stringify({
          virtualMachines: [{ id: "a", hostname: "edge", operationStatus: "OPERATION_STATUS_STOPPED", tags: [] }],
          totalCount: 1,
        }),
        { status: 200 },
      );
    };
    vm.evaluate(bundle);
    const out = await vm.evaluate(`(async () => {
      const tools = NodeRingsAISDK.nodeRingsTools({ token: "t", baseURL: "https://api.test", mode: "read-write" });
      const names = Object.keys(tools);
      // The tools create their own client lazily; give it the fake fetch through the global.
      globalThis.fetch = fakeFetch;
      const list = await tools.noderings_list_virtual_machines.execute({ status: "stopped" }, { toolCallId: "1", messages: [] });
      const refused = await tools.noderings_create_snapshot.execute({ vmId: "11111111-1111-4111-8111-111111111111", confirm: false }, { toolCallId: "2", messages: [] });
      return JSON.stringify({ count: names.length, list, refused: refused.error.slice(0, 35) });
    })()`);
    expect(JSON.parse(out)).toEqual({
      count: 19,
      list: { virtualMachines: [{ id: "a", hostname: "edge", status: "stopped", tags: [] }], total: 1, truncated: false },
      refused: "NodeRings error: confirm is not tru",
    });
    expect(calls).toEqual(["GET https://api.test/v1/virtual-machines?filterOperationStatus=OPERATION_STATUS_STOPPED&page=0&pageSize=100"]);
  });
});
