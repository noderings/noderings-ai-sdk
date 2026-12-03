# @noderings/ai-sdk

[![ci](https://github.com/noderings/noderings-ai-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/noderings/noderings-ai-sdk/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@noderings/ai-sdk)](https://www.npmjs.com/package/@noderings/ai-sdk)
[![npm provenance](https://img.shields.io/badge/npm-provenance-blue)](https://www.npmjs.com/package/@noderings/ai-sdk#provenance)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/noderings/noderings-ai-sdk/badge)](https://scorecard.dev/viewer/?uri=github.com/noderings/noderings-ai-sdk)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

[Vercel AI SDK](https://ai-sdk.dev) tools for [NodeRings](https://noderings.com). With them, a
model can search the NodeRings hosting marketplace and run servers for you: compare virtual
machine (Compute Instance) plans from independent providers, order a virtual machine, start and
stop it, take snapshots, manage DNS records and SSH keys, and find, register and manage domain
names.

The tools are **read-only by default**. Tools that change something must be turned on, and with
`nodeRingsToolApproval()` each one waits for the user's approval.

```sh
npm install @noderings/ai-sdk noderings ai zod
```

Works with `generateText`, `streamText`, `ToolLoopAgent` and `useChat` (AI SDK 7). The package
runs on **Node.js 22+, Vercel (serverless and Edge), Cloudflare Workers, Deno and Bun**. It
depends only on the official [`noderings`](https://github.com/noderings/noderings-js) SDK; `ai`
and `zod` are peer dependencies.

Full guide: <https://docs.noderings.com/docs/client-guides/vercel-ai-sdk>

## Authentication

Create a **service account** in the NodeRings console (Organization → Access Control → Service
accounts), give it only the permissions your agent needs, and set its token on the **server**:

```sh
NODERINGS_TOKEN=...                  # required
NODERINGS_ORGANIZATION_ID=...        # optional: act for another organization you belong to
```

The tools read `NODERINGS_TOKEN` on the first tool call, not at import time, so building a
Next.js app needs no token. **Never put the token in the browser**: no `NEXT_PUBLIC_` variable,
no client component. You can also pass `token`, `organizationId` and `baseURL`, or your own
`client: new NodeRings({...})`.

## Quick start

```ts
import { generateText, isStepCount } from "ai";
import { nodeRingsTools } from "@noderings/ai-sdk";

const { text } = await generateText({
  model: "openai/gpt-5-mini", // any tool-calling model; AI Gateway model id or a provider instance
  tools: nodeRingsTools(), // read-only by default; reads NODERINGS_TOKEN
  stopWhen: isStepCount(5),
  prompt: "Which of my NodeRings servers are stopped, and what does a 2 vCPU plan in Frankfurt cost?",
});

console.log(text);
```

More: [`examples/node/generate-text.ts`](examples/node/generate-text.ts),
[`examples/node/agent.ts`](examples/node/agent.ts) (a read-only `ToolLoopAgent`) and
[`examples/next`](examples/next) (a chat app with approval buttons).

## Tools

R = read, W = write (`mode: "read-write"`), D = destructive (`mode: "read-write"` and
`allowDestructive: true`). The names match the NodeRings LangChain tools
(`langchain-noderings`), so prompts carry over.
In `useChat`, a tool's message part type is `tool-<name>`, for example `tool-noderings_search_plans`.

| Tool | Kind | What it does |
|---|---|---|
| `noderings_search_plans` | R | Search virtual machine plans with a short query such as "2 vcpu 4 GB in Frankfurt": plan, region, provider, specs, price |
| `noderings_get_plan` | R | One plan: specs, prices, rating and every region it can be deployed in |
| `noderings_list_locations` | R | Cities and countries where plans are sold |
| `noderings_compare_providers` | R | Providers selling one plan code in one city, with prices, ratings, IPv6 and capacity |
| `noderings_list_distros` | R | Operating systems a new virtual machine can run |
| `noderings_list_ssh_keys` | R | Saved SSH public keys (id, name, type, fingerprint; never the key body) |
| `noderings_list_virtual_machines` | R | Virtual machines, optionally by status or tag |
| `noderings_get_virtual_machine` | R | One virtual machine with addresses, specs, tags and backup status |
| `noderings_list_snapshots` | R | Snapshots of a virtual machine |
| `noderings_list_dns_zones` | R | DNS zones with nameservers and delegation status |
| `noderings_list_dns_records` | R | Records in a zone, optionally by name and type |
| `noderings_search_domains` | R | Domain names for up to 5 keywords or names the model took from the user's words, with availability, first-year and renewal price |
| `noderings_check_domains` | R | Live availability and prices of exact names (up to 25) |
| `noderings_list_tld_prices` | R | Registration, renewal, transfer and restore price per TLD |
| `noderings_list_domains` | R | Registered domains, optionally expiring soon or needing attention |
| `noderings_get_domain` | R | One registered domain: state, expiry, renewal price, lock, nameservers, DNSSEC |
| `noderings_list_domain_events` | R | Activity log of a domain |
| `noderings_list_domain_contacts` | R | Saved registrant contacts (id, name, organization, country, email) |
| `noderings_get_domain_order` | R | A domain order and the progress of each domain |
| `noderings_get_account` | R | The organization the token acts for |
| `noderings_create_ssh_key` | W | Save an SSH **public** key |
| `noderings_create_virtual_machine` | W | Order a virtual machine (**spends money**); optionally wait for its IP addresses |
| `noderings_power_virtual_machine` | W | Start, stop or restart |
| `noderings_tag_virtual_machine` | W | Add or remove tags |
| `noderings_create_snapshot` | W | Snapshot a virtual machine's disk |
| `noderings_create_dns_zone` | W | Create a DNS zone |
| `noderings_upsert_dns_record` | W | Create a record (A, AAAA, CNAME, MX, TXT); replaces one only with `allowOverwrite` |
| `noderings_create_domain_order` | W | Order domain registrations and get the price with tax and the terms (nothing is charged) |
| `noderings_renew_domain` | W | Order a renewal and get the price (nothing is charged) |
| `noderings_checkout_domain_order` | W | Pay a domain order with the saved card (**spends money**) |
| `noderings_set_domain_nameservers` | W | NodeRings DNS or custom nameservers |
| `noderings_set_domain_auto_renew` | W | Automatic renewal on (needs consent to card charges) or off |
| `noderings_set_domain_transfer_lock` | W | Lock a domain; unlocking returns a portal link |
| `noderings_set_domain_dnssec` | W | DNSSEC managed by NodeRings, custom keys, or off |
| `noderings_reinstall_virtual_machine` | D | Reinstall with a new operating system (erases the disk) |
| `noderings_delete_virtual_machine` | D | Delete a virtual machine with its snapshots and backups |
| `noderings_delete_dns_record` | D | Delete records by name and type |
| `noderings_delete_ssh_key` | D | Remove a saved SSH key |

Tools return compact JSON (lists are capped, with `total` and `truncated`). Errors come back as
`{ error: "NodeRings error: ..." }` so the model can explain or recover; a cancelled generation
(`abortSignal`) cancels the API call and is not turned into a result.

Each tool also has its own factory (`searchPlansTool()`, `createVirtualMachineTool()`, ...) if you
want a single tool or your own names. Calling a factory is the opt-in for that tool: `mode`,
`allowDestructive`, `include` and `exclude` do not apply, but every check inside the tool does.

### How a model orders a server

1. `noderings_search_plans` → `planId` and `regionId`, and the price to tell the user.
2. `noderings_list_distros` → `distro`, for example `DISTRO_UBUNTU_24_04`.
3. `noderings_list_ssh_keys`, or `noderings_create_ssh_key` with the user's **public** key.
4. `noderings_create_virtual_machine` with `confirm: true` once the user agreed. With
   `wait: true` it waits up to 15 minutes and returns `ipv4` / `ipv6`.
5. The user connects with their own private key, usually `ssh root@<ipv4>` on standard images.

Passwords and private keys are never accepted. Usage-billed (hourly) plans need prepaid credit;
if there is not enough, the error states the minimum.

### How a model buys a domain

1. `noderings_search_domains` with keywords taken from what the user said ("a domain for my
   coffee shop Evergreen" → `["evergreen coffee"]`), or `noderings_check_domains` for exact names.
2. `noderings_create_domain_order` with the names the user picked. Nothing is charged: it returns
   the total with tax, the renewal price, `termsVersion` / `termsUrl` and, when auto-renew is on,
   `mitConsentText`.
3. The user reads the total and the terms and agrees.
4. `noderings_checkout_domain_order` with `acceptTermsVersion`, `expectedTotal` (refused if the
   price changed) and `mitConsent`. Domains are paid **by card only** (account credit and coupons
   do not apply), with the organization's default card unless `paymentMethodId` is given. When the
   card needs 3-D Secure, the tool returns `status: "requires_portal_verification"` and a
   `portalUrl` where the user finishes the purchase.
5. `noderings_get_domain_order` until the order is `completed`. New domains use NodeRings DNS
   unless nameservers were given, so `noderings_list_dns_zones` shows the new zone.

Renewals work the same way: `noderings_renew_domain`, then checkout. Transfer auth codes,
unlocking a domain and other steps that need the user to sign in again are only available in the
NodeRings portal; the tools return the portal link instead.

## Safety

```ts
import { nodeRingsTools, nodeRingsToolApproval } from "@noderings/ai-sdk";

const tools = nodeRingsTools({
  mode: "read-write",            // default "read-only"
  allowDestructive: false,       // delete and reinstall tools; needs read-write
  include: undefined,            // only these tool names
  exclude: ["noderings_create_dns_zone"],
  vmTagScope: "agent-managed",   // writes only touch VMs with this tag; new VMs get it
  dryRun: false,                 // writes describe the request instead of sending it
  maxListItems: 50,              // most items a list tool returns
});

const toolApproval = nodeRingsToolApproval(tools); // every write tool waits for the user
```

| Layer | What it does |
|---|---|
| Read-only by default | Without `mode: "read-write"` only the 20 read tools exist. |
| Destructive opt-in | Delete and reinstall tools also need `allowDestructive: true`. |
| `include` / `exclude` | Pick tools by name. Unknown names, or an `include` the mode does not allow, throw when the tools are built. |
| `confirm` | Every write tool refuses unless the model sends `confirm: true`; the description tells it to ask the user first. Nothing is sent before this check. |
| `confirmHostname` | Delete and reinstall read the virtual machine first and refuse unless `confirmHostname` equals its hostname. |
| `vmTagScope` | Power, tag, snapshot, reinstall and delete refuse virtual machines without the tag, and the tag cannot be removed. New virtual machines always get it. |
| `dryRun` | Writes run their checks and reads, then return `{ dryRun: true, wouldCall, body }`. |
| Tool approval | `nodeRingsToolApproval(tools)` returns a `toolApproval` map with `{ type: "user-approval", reason }` for every write tool, for `generateText`, `streamText` and `ToolLoopAgent`. |
| No secrets | No password, private key or raw user-data inputs; `noderings_create_ssh_key` rejects anything that looks like a private key. Outputs never contain the token or public key bodies. |

`NODERINGS_WRITE_TOOLS` lists every tool that changes something and `NODERINGS_DESTRUCTIVE_TOOLS`
the subset that deletes or erases.

Give the service account only the permissions the agent needs: the token's permissions are the
last line of defence.

## Next.js

[`examples/next`](examples/next) is a complete App Router chat: the route streams with
`toolApproval`, and the page shows **Approve** / **Deny** buttons for every write.

```ts
// app/api/chat/route.ts
import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type UIMessage } from "ai";
import { nodeRingsTools, nodeRingsToolApproval } from "@noderings/ai-sdk";

export const maxDuration = 60;

const tools = nodeRingsTools({ mode: "read-write", vmTagScope: "agent-managed" });

export async function POST(req: Request) {
  const { messages }: { messages: UIMessage[] } = await req.json();
  const result = streamText({
    model: "openai/gpt-5-mini",
    system: "You manage NodeRings servers. Quote prices only from noderings_search_plans. When a tool execution is not approved, do not retry it.",
    messages: await convertToModelMessages(messages),
    tools,
    toolApproval: nodeRingsToolApproval(tools),
    stopWhen: isStepCount(8),
  });
  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
```

In the page, `useChat` from `@ai-sdk/react` with
`sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses`; render parts with
`state === "approval-requested"` and call `addToolApprovalResponse({ id: part.approval.id, approved })`.

**Timeouts.** Vercel functions may stop before a virtual machine has started (up to 15 minutes).
On serverless, prefer `wait: false` (the default) and let the model poll with
`noderings_get_virtual_machine`, or raise `maxDuration` within your plan's limit.

**Rate limits.** The SDK retries HTTP 429 (honouring `Retry-After`) and transient 5xx errors on
safe calls, and virtual machine creates carry an idempotency key. The tools never fan out in
parallel and stop list iteration at `maxListItems`.

## MCP alternative

NodeRings also runs a hosted MCP server at `https://mcp.noderings.com/mcp`. Apps that prefer it
can use the AI SDK MCP client instead of this package:

```ts
import { createMCPClient } from "@ai-sdk/mcp";

const mcp = await createMCPClient({
  transport: { type: "http", url: "https://mcp.noderings.com/mcp", authProvider: myOAuthProvider },
});
const tools = await mcp.tools();
// … generateText({ tools, … }); then await mcp.close();
```

The difference: the hosted MCP server signs in as a NodeRings **user** through OAuth (see the
[MCP guide](https://docs.noderings.com/docs/client-guides/mcp.md)) and exposes a fixed tool set.
This package uses a **service-account token** on your server, runs on the Edge, and adds the
safety options above. See the AI SDK docs on [MCP tools](https://ai-sdk.dev/docs/ai-sdk-core/mcp-tools).

## Not supported

- Block volumes, load balancers, and resizing or upgrading a running virtual machine (the API
  only changes tags on an existing VM).
- Custom image upload: the operating system comes from the distro catalogue, a saved cloud-init
  profile or an Instant App.
- Webhooks or event streams: waiting is polling.
- Snapshots and backups exist per virtual machine; this version lists and creates snapshots only
  (no restore, no backups).

## Links

- NodeRings: <https://noderings.com> · Docs: <https://docs.noderings.com> · AI SDK guide:
  <https://docs.noderings.com/docs/client-guides/vercel-ai-sdk> · API description:
  <https://api.noderings.com/v1/openapi.json>
- JavaScript SDK: <https://github.com/noderings/noderings-js>
- AI SDK tool calling: <https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling>
- [CHANGELOG](CHANGELOG.md) · [CONTRIBUTING](CONTRIBUTING.md) · [SECURITY](SECURITY.md) · [RELEASING](RELEASING.md)

## License

[Apache-2.0](LICENSE) © NodeRings
