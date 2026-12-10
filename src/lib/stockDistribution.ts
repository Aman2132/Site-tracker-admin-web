import type { ProjectInventoryItem, Site, SiteInventoryAllocation } from "../types/domain.ts";

const round = (value: number) => Math.round(value * 1000) / 1000;

export function stockDistribution(item: ProjectInventoryItem, allocations: SiteInventoryAllocation[], sites: Site[]) {
  const projectSites = sites.filter((site) => site.projectId === item.projectId);
  const rows = new Map<
    string,
    { siteId: string; site: Site | undefined; inProject: boolean; allocated: number; used: number }
  >(projectSites.map((site) => [site.id, { siteId: site.id, site, inProject: true, allocated: 0, used: 0 }]));
  for (const allocation of allocations) {
    if (allocation.projectId !== item.projectId || allocation.projectItemId !== item.id) continue;
    const row = rows.get(allocation.siteId) ?? {
      siteId: allocation.siteId,
      site: sites.find((site) => site.id === allocation.siteId),
      inProject: false,
      allocated: 0,
      used: 0,
    };
    row.allocated += allocation.quantity;
    row.used += allocation.usedQuantity;
    rows.set(allocation.siteId, row);
  }
  const distribution = [...rows.values()]
    .map((row) => ({
      ...row,
      allocated: round(row.allocated),
      used: round(row.used),
      remaining: round(row.allocated - row.used),
      share: item.quantity > 0 ? Math.round((row.allocated / item.quantity) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.allocated - a.allocated || (a.site?.name ?? a.siteId).localeCompare(b.site?.name ?? b.siteId));
  const allocated = round(distribution.reduce((total, row) => total + row.allocated, 0));
  const used = round(distribution.reduce((total, row) => total + row.used, 0));
  return {
    sites: distribution,
    allocated,
    used,
    unallocated: round(item.quantity - allocated),
    totalsDiffer: Math.abs(allocated - item.allocatedQuantity) > 0.001 || Math.abs(used - item.usedQuantity) > 0.001,
  };
}
