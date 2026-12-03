// One factory per tool, for apps that want a single tool or their own tool names:
//   const tools = { servers: listVirtualMachinesTool(), plans: searchPlansTool() };
// A factory always returns its tool: `mode`, `allowDestructive`, `include` and `exclude` do not
// apply (calling the factory is the opt-in). Every other safety option and every check inside
// the tool (confirm, confirmHostname, vmTagScope, dryRun, allowOverwrite) still applies.
import type { Tool } from "ai";
import type { NodeRingsToolsOptions } from "./options.js";
import { resolveOptions } from "./options.js";
import { BY_NAME } from "./registry.js";
import { buildTool, clientGetter, type NodeRingsToolName } from "./tools.js";

export type NodeRingsToolOptions = Omit<NodeRingsToolsOptions, "mode" | "allowDestructive" | "include" | "exclude">;

function factory(name: NodeRingsToolName): (options?: NodeRingsToolOptions) => Tool {
  return (options = {}) => {
    const resolved = resolveOptions({ ...options, mode: "read-write", allowDestructive: true });
    return buildTool(BY_NAME.get(name)!, resolved, clientGetter(options), options.strict);
  };
}

export const searchPlansTool = factory("noderings_search_plans");
export const getPlanTool = factory("noderings_get_plan");
export const listLocationsTool = factory("noderings_list_locations");
export const compareProvidersTool = factory("noderings_compare_providers");
export const listDistrosTool = factory("noderings_list_distros");
export const listSshKeysTool = factory("noderings_list_ssh_keys");
export const listVirtualMachinesTool = factory("noderings_list_virtual_machines");
export const getVirtualMachineTool = factory("noderings_get_virtual_machine");
export const listSnapshotsTool = factory("noderings_list_snapshots");
export const listDnsZonesTool = factory("noderings_list_dns_zones");
export const listDnsRecordsTool = factory("noderings_list_dns_records");
export const searchDomainsTool = factory("noderings_search_domains");
export const checkDomainsTool = factory("noderings_check_domains");
export const listTldPricesTool = factory("noderings_list_tld_prices");
export const listDomainsTool = factory("noderings_list_domains");
export const getDomainTool = factory("noderings_get_domain");
export const listDomainEventsTool = factory("noderings_list_domain_events");
export const listDomainContactsTool = factory("noderings_list_domain_contacts");
export const getDomainOrderTool = factory("noderings_get_domain_order");
export const getAccountTool = factory("noderings_get_account");
export const createSshKeyTool = factory("noderings_create_ssh_key");
export const createVirtualMachineTool = factory("noderings_create_virtual_machine");
export const powerVirtualMachineTool = factory("noderings_power_virtual_machine");
export const tagVirtualMachineTool = factory("noderings_tag_virtual_machine");
export const createSnapshotTool = factory("noderings_create_snapshot");
export const createDnsZoneTool = factory("noderings_create_dns_zone");
export const upsertDnsRecordTool = factory("noderings_upsert_dns_record");
export const createDomainOrderTool = factory("noderings_create_domain_order");
export const renewDomainTool = factory("noderings_renew_domain");
export const checkoutDomainOrderTool = factory("noderings_checkout_domain_order");
export const setDomainNameserversTool = factory("noderings_set_domain_nameservers");
export const setDomainAutoRenewTool = factory("noderings_set_domain_auto_renew");
export const setDomainTransferLockTool = factory("noderings_set_domain_transfer_lock");
export const setDomainDnssecTool = factory("noderings_set_domain_dnssec");
export const reinstallVirtualMachineTool = factory("noderings_reinstall_virtual_machine");
export const deleteVirtualMachineTool = factory("noderings_delete_virtual_machine");
export const deleteDnsRecordTool = factory("noderings_delete_dns_record");
export const deleteSshKeyTool = factory("noderings_delete_ssh_key");
