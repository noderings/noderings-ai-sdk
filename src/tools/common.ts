import { z } from "zod/v4";

// Any 8-4-4-4-12 hex id (the API uses UUIDs). z.guid() does not check the UUID version bits.
export const id = (what: string) => z.guid().describe(what);
export const confirm = z.boolean().describe("Set to true only after the user agreed to this change.");
export const confirmExplicit = z.boolean().describe("Set to true only after the user explicitly asked for this.");
export const distroField = z
  .string()
  .regex(/^DISTRO_[A-Z0-9_]+$/)
  .describe("Operating system, a 'distro' value from noderings_list_distros, for example DISTRO_UBUNTU_24_04.");
export const sshKeyIdsField = z
  .array(z.guid())
  .min(1)
  .describe("Ids of saved SSH public keys (from noderings_list_ssh_keys) that may log in. At least one.");

/** Collects at most `scanLimit` items from an `...All` iterator, keeping `keep` matching ones. */
export async function collect<T>(
  iter: AsyncIterable<T>,
  keep: number,
  match: (item: T) => boolean = () => true,
  scanLimit = 1000,
): Promise<{ items: T[]; total: number }> {
  const items: T[] = [];
  let total = 0;
  let scanned = 0;
  for await (const item of iter) {
    if (++scanned > scanLimit) break;
    if (!match(item)) continue;
    total++;
    if (items.length < keep) items.push(item);
  }
  return { items, total };
}
