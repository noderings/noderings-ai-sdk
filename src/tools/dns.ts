import { z } from "zod/v4";
import { defineTool } from "../define.js";
import { RefusedError } from "../errors.js";
import * as f from "../format.js";
import { dryRun, requireConfirm } from "../safety.js";
import { collect, confirm, confirmExplicit, id } from "./common.js";

const zoneId = id("DNS zone id, from noderings_list_dns_zones.");
const recordName = z
  .string()
  .min(1)
  .max(253)
  .describe("Record name: '@' for the apex, a relative label such as 'www', or a full hostname.");

export const listDnsZones = defineTool({
  name: "noderings_list_dns_zones",
  kind: "read",
  description:
    "List the DNS zones hosted on NodeRings with their ids, assigned nameservers and whether delegation at the registrar is working.",
  inputSchema: z.object({}),
  async run(_input, ctx) {
    const max = ctx.options.maxListItems;
    const { items, total } = await collect(ctx.client().dnsZone.listDnsZonesAll({}, { signal: ctx.signal }), max);
    return f.capped("zones", items.map(f.dnsZone), max, total);
  },
});

export const listDnsRecords = defineTool({
  name: "noderings_list_dns_records",
  kind: "read",
  description: "List DNS records in a zone, optionally filtered by name and type.",
  inputSchema: z.object({
    zoneId,
    name: z.string().min(1).optional().describe("Only records with this name."),
    type: z.string().min(1).optional().describe("Only records of this type, for example A or TXT."),
  }),
  async run(input, ctx) {
    const max = ctx.options.maxListItems;
    const res = await ctx
      .client()
      .dnsRecord.listDnsRecords(
        input.zoneId,
        { ...(input.name ? { name: input.name } : {}), ...(input.type ? { type: input.type.toUpperCase() } : {}), page: 0, pageSize: max },
        { signal: ctx.signal },
      );
    const rows = (res.records ?? []).map(f.dnsRecord);
    return f.capped("records", rows, max, Math.max(res.totalCount ?? rows.length, rows.length));
  },
});

export const createDnsZone = defineTool({
  name: "noderings_create_dns_zone",
  kind: "write",
  approvalReason: "Creates a DNS zone on NodeRings.",
  description:
    "Create an empty DNS zone on NodeRings for an apex domain such as example.com. The user must still point the domain's nameservers at the assigned NodeRings nameservers at their registrar. Set confirm=true only after the user agreed.",
  inputSchema: z.object({
    name: z.string().min(3).max(253).describe("The apex domain, for example example.com."),
    confirm,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    const body = { name: input.name.trim().toLowerCase().replace(/\.$/, "") };
    if (ctx.options.dryRun) return dryRun("POST /v1/dns/zones", body);
    const res = await ctx.client().dnsZone.createDnsZone(body, { signal: ctx.signal });
    return {
      zone: f.dnsZone(res.zone ?? {}),
      next: "Ask the user to set the domain's nameservers at their registrar to the nameservers listed above.",
    };
  },
});

export const upsertDnsRecord = defineTool({
  name: "noderings_upsert_dns_record",
  kind: "write",
  approvalReason: "Creates or replaces a DNS record.",
  description:
    "Create a DNS record (name, type, TTL, values). If a record with the same name and type exists, it is replaced only when allowOverwrite=true. Set confirm=true only after the user agreed.",
  inputSchema: z.object({
    zoneId,
    name: recordName,
    type: z.enum(["A", "AAAA", "CNAME", "MX", "TXT"]).describe("Record type."),
    ttl: z.number().int().min(60).max(86400).optional().describe("Time to live in seconds (default 300)."),
    values: z
      .array(z.string().min(1))
      .min(1)
      .describe("Record values: IPv4 for A, IPv6 for AAAA, a hostname for CNAME, 'priority hostname' for MX, text for TXT."),
    allowOverwrite: z.boolean().optional().describe("Replace an existing record with the same name and type (default false)."),
    confirm,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm);
    const record = { name: input.name.trim(), type: input.type, ttl: input.ttl ?? 300, rdata: input.values };
    if (!input.allowOverwrite) {
      const res = await ctx
        .client()
        .dnsRecord.listDnsRecords(input.zoneId, { name: record.name, type: record.type }, { signal: ctx.signal });
      const same = (res.records ?? []).some(
        (r) => (r.name ?? "").toLowerCase() === record.name.toLowerCase() && (r.type ?? "").toUpperCase() === record.type,
      );
      if (same) {
        throw new RefusedError(
          `A ${record.type} record named ${record.name} already exists. Show it to the user; set allowOverwrite=true only if they want it replaced.`,
        );
      }
    }
    if (ctx.options.dryRun) return dryRun(`PUT /v1/dns/zones/${input.zoneId}/records`, { record });
    const out = await ctx.client().dnsRecord.upsertDnsRecord(input.zoneId, { record }, { signal: ctx.signal });
    return { record: f.dnsRecord(out) };
  },
});

export const deleteDnsRecord = defineTool({
  name: "noderings_delete_dns_record",
  kind: "destructive",
  approvalReason: "Deletes DNS records.",
  description:
    "DESTRUCTIVE: delete all DNS records with this name and type from a zone. Set confirm=true only after the user explicitly asked.",
  inputSchema: z.object({
    zoneId,
    name: recordName,
    type: z.string().min(1).max(16).describe("Record type, for example A or TXT."),
    confirm: confirmExplicit,
  }),
  async run(input, ctx) {
    requireConfirm(input.confirm, true);
    const query = { name: input.name.trim(), type: input.type.trim().toUpperCase() };
    if (ctx.options.dryRun) return dryRun(`DELETE /v1/dns/zones/${input.zoneId}/records`, query);
    await ctx.client().dnsRecord.deleteDnsRecord(input.zoneId, query, { signal: ctx.signal });
    return { deleted: true, zoneId: input.zoneId, ...query };
  },
});
