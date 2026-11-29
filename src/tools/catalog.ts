import { z } from "zod/v4";
import { defineTool } from "../define.js";
import * as f from "../format.js";

export const listDistros = defineTool({
  name: "noderings_list_distros",
  kind: "read",
  description:
    "List the operating systems a new virtual machine can run. Use the 'distro' value (for example DISTRO_UBUNTU_24_04) in noderings_create_virtual_machine.",
  inputSchema: z.object({}),
  async run(_input, ctx) {
    const res = await ctx.client().metadata.listDistros({ signal: ctx.signal });
    return f.capped("distros", (res.distros ?? []).map(f.distro), ctx.options.maxListItems);
  },
});
