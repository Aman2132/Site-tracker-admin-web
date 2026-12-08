import type { InventoryUsageRecord, Project, ProjectInventoryItem, Site, SiteInventoryAllocation, SupervisorUpdateFields } from "../types/domain.ts";

/** Normalises a project or site name for case- and whitespace-insensitive uniqueness checks. */
export const normalizeEntityName = (name: string): string =>
  name.trim().replace(/\s+/g, " ").toLowerCase();

/** Validates a project name: at least 3 chars and unique across all projects. */
export function projectNameProblem(
  name: string,
  existingProjects: Pick<Project, "id" | "name">[],
  excludeId?: string
): string | null {
  const trimmed = name.trim();
  if (trimmed.length < 3) return "Give the project a name (at least 3 characters)";
  const norm = normalizeEntityName(trimmed);
  if (existingProjects.some(p => p.id !== excludeId && normalizeEntityName(p.name) === norm)) {
    return "A project with this name already exists";
  }
  return null;
}

/** Validates a site name: at least 3 chars and unique across existing and queued sites. */
export function siteNameProblem(
  name: string,
  existingSites: Pick<Site, "id" | "name">[],
  pendingSiteNames: string[] = [],
  excludeId?: string
): string | null {
  const trimmed = name.trim();
  if (trimmed.length < 3) return "Give the site a name your crew will recognise";
  const norm = normalizeEntityName(trimmed);
  if (existingSites.some(s => s.id !== excludeId && normalizeEntityName(s.name) === norm)) {
    return "A site with this name already exists";
  }
  if (pendingSiteNames.some(pending => normalizeEntityName(pending) === norm)) {
    return "You already added a site with this name";
  }
  return null;
}

/** One site can belong to at most one project: only unassigned sites (or sites already in `targetProjectId`) may attach. */
export function canAttachSiteToProject(site: Pick<Site, "projectId">, targetProjectId?: string): boolean {
  return !site.projectId || (targetProjectId != null && site.projectId === targetProjectId);
}

/** Inventory arithmetic shared by the dashboard and the mobile integration. */
export const EPSILON = 1e-9;

export const availableToAllocate = (item: Pick<ProjectInventoryItem, "quantity" | "allocatedQuantity">) =>
  Math.max(0, item.quantity - item.allocatedQuantity);

/** Computes a clean preset quantity from a maximum pool, capped cleanly at 2 decimal places. */
export function presetQuantity(max: number, fraction: number): number {
  if (!Number.isFinite(max) || max <= 0 || !Number.isFinite(fraction) || fraction <= 0) return 0;
  if (fraction >= 1) return Math.round(max * 100) / 100;
  const raw = Math.round(max * fraction * 100) / 100;
  return Math.min(max, raw);
}

export const availableAtSite = (allocation: Pick<SiteInventoryAllocation, "quantity" | "usedQuantity">) =>
  Math.round((allocation.quantity - allocation.usedQuantity) * 1000) / 1000;

/** Mean consumption percentage (0–100) across a site's allocations (unit-safe across mixed units). */
export function siteConsumptionPercent(
  allocations: Pick<SiteInventoryAllocation, "quantity" | "usedQuantity">[]
): number {
  const valid = allocations.filter(a => a.quantity > 0);
  if (valid.length === 0) return 0;
  const totalShare = valid.reduce(
    (sum, a) => sum + Math.min(1, Math.max(0, a.usedQuantity / a.quantity)),
    0
  );
  return Math.round((totalShare / valid.length) * 100);
}

export type StockLevel = "out" | "critical" | "low" | "ok";

export interface StockAlert {
  level: StockLevel;
  percent: number;
  label: string;
}

/** Evaluates stock health for project stock and site allocations. */
export function getStockAlert(total: number, available: number): StockAlert {
  if (total <= 0) return { level: "ok", percent: 100, label: "No stock set" };
  if (available < 0) return { level: "out", percent: 0, label: `Over (${round(available)})` };
  const percent = Math.round((Math.max(0, available) / total) * 100);
  if (available <= 0) return { level: "out", percent: 0, label: "Out of stock" };
  if (percent <= 10) return { level: "critical", percent, label: `Critical (${percent}% left)` };
  if (percent <= 25) return { level: "low", percent, label: `Low stock (${percent}% left)` };
  return { level: "ok", percent, label: `${percent}% available` };
}

/** Validates recorded usage quantity; allows exceeding site allocation (shown as negative balance). */
export function usageProblem(_available: number, requested: number): string | null {
  if (!Number.isFinite(requested) || requested <= 0) return "Usage must be a number above 0.";
  return null;
}

export function allocationProblem(available: number, requested: number): string | null {
  if (!Number.isFinite(requested) || requested <= 0) return "Allocation must be a number above 0.";
  if (requested > available + EPSILON) return `Only ${round(available)} remain unallocated in this project.`;
  return null;
}

/** True when a supervisor updated this item more recently than an admin reviewed it. */
export function isSupervisorHighlighted(item: Pick<SupervisorUpdateFields, "supervisorUpdatedAt" | "supervisorReviewedAt">): boolean {
  return (
    typeof item.supervisorUpdatedAt === "number" &&
    (item.supervisorReviewedAt == null || item.supervisorUpdatedAt > item.supervisorReviewedAt)
  );
}

/** Validates admin edits to a project stock record against already-allocated totals. */
export function editProjectStockProblem(
  item: Pick<ProjectInventoryItem, "allocatedQuantity" | "usedQuantity" | "unit">,
  next: { name: string; unit: string; quantity: number }
): string | null {
  if (!next.name.trim()) return "Name the item.";
  if (!next.unit.trim()) return "Pick a unit.";
  if (!Number.isFinite(next.quantity) || next.quantity <= 0) return "Quantity must be a number above 0.";
  if (next.quantity + EPSILON < item.allocatedQuantity) {
    return `Cannot lower below ${round(item.allocatedQuantity)} ${item.unit} already allocated to sites.`;
  }
  return null;
}

/** Validates admin edits to a site allocation against project pool capacity. */
export function editSiteAllocationProblem(
  allocation: Pick<SiteInventoryAllocation, "quantity" | "usedQuantity" | "unit">,
  projectItem: Pick<ProjectInventoryItem, "quantity" | "allocatedQuantity" | "unit">,
  next: { quantity: number; usedQuantity: number }
): string | null {
  if (!Number.isFinite(next.quantity) || next.quantity <= 0) return "Allocated quantity must be above 0.";
  if (!Number.isFinite(next.usedQuantity) || next.usedQuantity < 0) return "Used quantity must be 0 or more.";
  const maxAllowedForThisSite = Math.max(0, projectItem.quantity - projectItem.allocatedQuantity + allocation.quantity);
  if (next.quantity > maxAllowedForThisSite + EPSILON) {
    return `Only ${round(maxAllowedForThisSite)} ${projectItem.unit} total available in the project for this site.`;
  }
  return null;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const optionalText = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const optionalNumber = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

function supervisorFields(data: Record<string, unknown>): SupervisorUpdateFields {
  return {
    editedAt: optionalNumber(data.editedAt),
    supervisorUpdatedAt: optionalNumber(data.supervisorUpdatedAt),
    supervisorUpdatedBy: optionalText(data.supervisorUpdatedBy),
    supervisorUpdatedById: optionalText(data.supervisorUpdatedById),
    supervisorUpdateSummary: optionalText(data.supervisorUpdateSummary),
    supervisorNote: optionalText(data.supervisorNote),
    supervisorReviewedAt: optionalNumber(data.supervisorReviewedAt),
  };
}

export function toProjectInventoryItem(id: string, data: Record<string, unknown>): ProjectInventoryItem {
  return {
    id,
    projectId: text(data.projectId),
    name: text(data.name),
    unit: text(data.unit),
    quantity: number(data.quantity),
    allocatedQuantity: number(data.allocatedQuantity),
    usedQuantity: number(data.usedQuantity),
    note: optionalText(data.note),
    receivedAt: number(data.receivedAt),
    ...supervisorFields(data),
  };
}

export function toSiteInventoryAllocation(id: string, data: Record<string, unknown>): SiteInventoryAllocation {
  return {
    id,
    projectId: text(data.projectId),
    projectItemId: text(data.projectItemId),
    siteId: text(data.siteId),
    name: text(data.name),
    unit: text(data.unit),
    quantity: number(data.quantity),
    usedQuantity: number(data.usedQuantity),
    allocatedAt: number(data.allocatedAt),
    ...supervisorFields(data),
  };
}

export function toInventoryUsageRecord(id: string, data: Record<string, unknown>): InventoryUsageRecord {
  const actorRole =
    data.actorRole === "admin" ? "admin" : data.actorRole === "supervisor" ? "supervisor" : "crew";
  return {
    id,
    projectId: text(data.projectId),
    siteId: text(data.siteId),
    allocationId: text(data.allocationId),
    projectItemId: text(data.projectItemId),
    name: text(data.name),
    unit: text(data.unit),
    quantity: number(data.quantity),
    note: optionalText(data.note),
    proofPhotoIds: Array.isArray(data.proofPhotoIds) ? data.proofPhotoIds.filter((value): value is string => typeof value === "string") : [],
    actorId: text(data.actorId),
    actorName: text(data.actorName),
    actorRole,
    at: number(data.at),
  };
}
