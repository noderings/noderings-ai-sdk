import { z } from "zod/v4";
import { defineTool } from "../define.js";
import * as f from "../format.js";

export const getAccount = defineTool({
  name: "noderings_get_account",
  kind: "read",
  description: "Show which NodeRings organization this token acts for (name and id). Use it to confirm the account before making changes.",
  inputSchema: z.object({}),
  async run(_input, ctx) {
    const res = await ctx.client().organization.getOrganization({ signal: ctx.signal });
    return { organization: f.organization(res.organization) };
  },
});
