import { z } from "zod/v4";
import { defineTool } from "../define.js";
import * as f from "../format.js";
import { id } from "./common.js";

const BILLING = { subscription: "BILLING_TYPE_SUBSCRIPTION", usage: "BILLING_TYPE_USAGE" } as const;
const SORT = {
  cheapest: "PROVIDER_PLAN_PRICE_SORT_LEAST_EXPENSIVE_FIRST",
  most_expensive: "PROVIDER_PLAN_PRICE_SORT_MOST_EXPENSIVE_FIRST",
} as const;

export const searchPlans = defineTool({
  name: "noderings_search_plans",
  kind: "read",
  description:
    "Search the NodeRings marketplace for virtual machine (Compute Instance) plans with a short natural-language query, for example '2 vcpu 4 GB in Frankfurt' or 'cheapest 1 vcpu in Ashburn'. Returns planId, regionId, provider, city, country, vCPUs, RAM GB, disk GB, billing type and listed price. Use planId and regionId with noderings_create_virtual_machine. Never invent prices or plans; only quote what this tool returns.",
  inputSchema: z.object({
    query: z.string().min(1).max(200).describe("What to look for, for example '2 vcpu 4 GB in Frankfurt'."),
    billingType: z
      .enum(["subscription", "usage"])
      .optional()
      .describe("Only monthly subscription plans or only usage-billed (hourly, prepaid credit) plans."),
    limit: z.number().int().min(1).max(50).optional().describe("Most results to return (default 10)."),
  }),
  async run(input, ctx) {
    const limit = Math.min(input.limit ?? 10, ctx.options.maxListItems);
    const res = await ctx.client().marketplace.searchMarketplace(
      {
        query: input.query,
        page: 0,
        pageSize: limit,
        ...(input.billingType ? { filterBillingType: BILLING[input.billingType] } : {}),
      },
      { signal: ctx.signal },
    );
    const rows = (res.results ?? []).map(f.searchResult);
    return f.capped("plans", rows, limit, Math.max(res.totalCount ?? rows.length, rows.length));
  },
});

export const getPlan = defineTool({
  name: "noderings_get_plan",
  kind: "read",
  description: "Get one marketplace plan by planId: specs, prices, provider rating and every regionId it can be deployed in.",
  inputSchema: z.object({ planId: id("Plan id from noderings_search_plans.") }),
  async run(input, ctx) {
    return { plan: f.plan(await ctx.client().marketplace.getMarketplacePlan(input.planId, { signal: ctx.signal })) };
  },
});

export const listLocations = defineTool({
  name: "noderings_list_locations",
  kind: "read",
  description:
    "List the cities and countries where virtual machine plans are sold on NodeRings. Use a city or country in a noderings_search_plans query.",
  inputSchema: z.object({}),
  async run(_input, ctx) {
    const res = await ctx.client().marketplace.listAvailableRegions({ filterAssetType: "ASSET_TYPE_VM" }, { signal: ctx.signal });
    const rows = (res.regions ?? []).map((r) => ({ city: r.city, country: r.country }));
    return f.capped("locations", rows, ctx.options.maxListItems);
  },
});

export const compareProviders = defineTool({
  name: "noderings_compare_providers",
  kind: "read",
  description:
    "Compare the providers that sell one plan code in one city, with prices, ratings, IPv6 availability and capacity. planCode, country and city come from noderings_search_plans or noderings_get_plan results.",
  inputSchema: z.object({
    planCode: z.string().min(1).describe("Plan code, for example SC-GC-2C-4G-80."),
    country: z.string().min(1).describe("Country as returned by the search, for example Germany."),
    city: z.string().min(1).describe("City as returned by the search, for example Frankfurt."),
    sort: z.enum(["cheapest", "most_expensive"]).optional().describe("Order by price."),
    ipv6Only: z.boolean().optional().describe("Only providers with IPv6 in this city (default false)."),
    limit: z.number().int().min(1).max(50).optional().describe("Most providers to return (default 10)."),
  }),
  async run(input, ctx) {
    const limit = Math.min(input.limit ?? 10, ctx.options.maxListItems);
    const res = await ctx.client().marketplace.listProviders(
      {
        filterPlanCode: input.planCode,
        filterCountry: input.country,
        filterCity: input.city,
        page: 0,
        pageSize: limit,
        ...(input.sort ? { planPriceSort: SORT[input.sort] } : {}),
        ...(input.ipv6Only ? { filterIpv6AvailableOnly: true } : {}),
      },
      { signal: ctx.signal },
    );
    const rows = (res.providers ?? []).map(f.provider);
    return f.capped("providers", rows, limit, Math.max(res.totalCount ?? rows.length, rows.length));
  },
});
