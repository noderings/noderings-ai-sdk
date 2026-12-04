import type { ToolDefinition } from "./define.js";
import { getAccount } from "./tools/account.js";
import { listDistros } from "./tools/catalog.js";
import { createDnsZone, deleteDnsRecord, listDnsRecords, listDnsZones, upsertDnsRecord } from "./tools/dns.js";
import {
  checkDomains,
  checkoutDomainOrder,
  createDomainOrder,
  getDomain,
  getDomainOrder,
  listDomainContacts,
  listDomainEvents,
  listDomains,
  listTldPrices,
  renewDomain,
  searchDomains,
  setDomainAutoRenew,
  setDomainDnssec,
  setDomainNameservers,
  setDomainTransferLock,
} from "./tools/domains.js";
import { compareProviders, getPlan, listLocations, searchPlans } from "./tools/marketplace.js";
import { createSnapshot, listSnapshots } from "./tools/snapshots.js";
import { createSshKey, deleteSshKey, listSshKeys } from "./tools/ssh-keys.js";
import {
  createVirtualMachine,
  deleteVirtualMachine,
  getVirtualMachine,
  listVirtualMachines,
  powerVirtualMachine,
  reinstallVirtualMachine,
  tagVirtualMachine,
} from "./tools/virtual-machines.js";

// biome-ignore lint/suspicious/noExplicitAny: each definition has its own input schema
export type AnyDefinition = ToolDefinition<any>;

/** Every tool, in the order they are returned. */
export const DEFINITIONS: readonly AnyDefinition[] = [
  searchPlans,
  getPlan,
  listLocations,
  compareProviders,
  listDistros,
  listSshKeys,
  listVirtualMachines,
  getVirtualMachine,
  listSnapshots,
  listDnsZones,
  listDnsRecords,
  searchDomains,
  checkDomains,
  listTldPrices,
  listDomains,
  getDomain,
  listDomainEvents,
  listDomainContacts,
  getDomainOrder,
  getAccount,
  createSshKey,
  createVirtualMachine,
  powerVirtualMachine,
  tagVirtualMachine,
  createSnapshot,
  createDnsZone,
  upsertDnsRecord,
  createDomainOrder,
  renewDomain,
  checkoutDomainOrder,
  setDomainNameservers,
  setDomainAutoRenew,
  setDomainTransferLock,
  setDomainDnssec,
  reinstallVirtualMachine,
  deleteVirtualMachine,
  deleteDnsRecord,
  deleteSshKey,
];

export const BY_NAME: ReadonlyMap<string, AnyDefinition> = new Map(DEFINITIONS.map((d) => [d.name, d]));
