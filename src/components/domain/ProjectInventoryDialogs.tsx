"use client";

import { EntityName } from "@/components/domain/EntityName";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Building2,
  Camera,
  Check,
  CheckCheck,
  FolderKanban,
  Loader2,
  Package,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ChoiceChip, Field, TextInput } from "@/components/domain/FormBits";
import { SegmentedControl } from "@/components/domain/SegmentedControl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { describeChanges, describeFields } from "@/lib/auditLog";
import { formatDateTime, timeAgo } from "@/lib/format";
import { formatQuantity, UNITS } from "@/lib/inventory";
import {
  allocationProblem,
  availableAtSite,
  availableToAllocate,
  canAttachSiteToProject,
  editProjectStockProblem,
  editSiteAllocationProblem,
  EPSILON,
  getStockAlert,
  isSupervisorHighlighted,
  presetQuantity,
  siteNameProblem,
} from "@/lib/projectInventory";
import { attempt, useLiveStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type {
  InventoryUsageRecord,
  Project,
  ProjectInventoryItem,
  Site,
  SiteInventoryAllocation,
  SitePhoto,
  SiteStatus,
  SupervisorUpdateFields,
} from "@/types/domain";

const SITE_COLORS = ["#1c4ff0", "#0f9d58", "#a142f4", "#e2670f", "#12b5cb", "#d93025"];

/** Violet attribution badge + inline "Mark reviewed" button for items updated by a supervisor. */
export function SupervisorUpdateBadge({
  item,
  collectionName,
  id,
  compact = false,
}: {
  item: SupervisorUpdateFields & { name?: string };
  collectionName: "siteInventory" | "projectInventory" | "inventory";
  id: string;
  compact?: boolean;
}) {
  const { markInventoryReviewed } = useLiveStore();
  const [busy, setBusy] = useState(false);

  if (!isSupervisorHighlighted(item)) return null;

  const markReviewed = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    const ok = await attempt(
      `Marked inventory update reviewed (${item.name ?? id})`,
      () => markInventoryReviewed(collectionName, id),
      { targetType: "inventory", targetId: id }
    );
    setBusy(false);
    if (ok) toast.success("Marked as reviewed");
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-xl border border-field-update/40 bg-field-update-soft px-2.5 py-1.5 text-xs text-field-update",
        compact && "px-2 py-1"
      )}
    >
      <span className="inline-flex items-center gap-1 font-bold">
        <Sparkles className="size-3.5 shrink-0 text-field-update" />
        On-site update: {item.supervisorUpdatedBy || "Team member"}
      </span>
      {item.supervisorUpdateSummary && (
        <span className="font-medium opacity-90">· {item.supervisorUpdateSummary}</span>
      )}
      {item.supervisorUpdatedAt != null && (
        <span className="opacity-75" title={formatDateTime(item.supervisorUpdatedAt)}>
          · {timeAgo(item.supervisorUpdatedAt)}
        </span>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={markReviewed}
        className="ml-auto h-6 rounded-lg border border-field-update/30 bg-card/80 px-2 text-[11px] font-bold text-foreground hover:bg-card"
      >
        {busy ? <Loader2 className="size-3 animate-spin" /> : <CheckCheck className="size-3 text-success" />}
        Mark reviewed
      </Button>
    </div>
  );
}

export function StockAlertBadge({
  total,
  available,
  outLabel = "Out of stock",
}: {
  total: number;
  available: number;
  outLabel?: string;
}) {
  const alert = getStockAlert(total, available);
  if (alert.level === "out") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">
        <AlertTriangle className="size-3" /> {available < 0 ? alert.label : outLabel}
      </span>
    );
  }
  if (alert.level === "critical" || alert.level === "low") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning-soft px-2 py-0.5 text-[11px] font-bold text-warning-foreground">
        <AlertTriangle className="size-3" /> {alert.label}
      </span>
    );
  }
  return null;
}

export function InventoryProgressBar({
  total,
  used,
  allocated,
  className,
}: {
  total: number;
  used: number;
  allocated?: number;
  className?: string;
}) {
  const safeTotal = Math.max(total, 1);
  const usedPct = Math.min(100, Math.max(0, (used / safeTotal) * 100));
  const allocPct = allocated != null ? Math.min(100, Math.max(usedPct, (allocated / safeTotal) * 100)) : null;
  const available = allocated != null ? Math.max(0, total - allocated) : Math.max(0, total - used);
  const level = getStockAlert(total, available).level;

  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-muted relative", className)}>
      {allocPct != null && (
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-primary/25 transition-all"
          style={{ width: `${allocPct}%` }}
        />
      )}
      <div
        className={cn(
          "relative h-full rounded-full transition-all",
          level === "out" ? "bg-danger" : level === "critical" || level === "low" ? "bg-warning" : "bg-primary"
        )}
        style={{ width: `${usedPct}%` }}
      />
    </div>
  );
}

export function ActorRoleBadge({ role }: { role: InventoryUsageRecord["actorRole"] }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
        role === "supervisor"
          ? "bg-warning-soft text-warning-foreground"
          : role === "admin"
            ? "bg-accent text-primary"
            : "bg-muted text-muted-foreground"
      )}
    >
      {role}
    </span>
  );
}

/** Add or edit a project-level stock item. */
export function ProjectStockDialog({
  open,
  onOpenChange,
  projects,
  fixedProjectId,
  item,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  projects: Project[];
  fixedProjectId?: string;
  item?: ProjectInventoryItem | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[520px]">
        {open && (
          <ProjectStockForm
            key={item?.id ?? `new-${fixedProjectId ?? "any"}`}
            projects={projects}
            fixedProjectId={fixedProjectId}
            item={item ?? null}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ProjectStockForm({
  projects,
  fixedProjectId,
  item,
  onClose,
}: {
  projects: Project[];
  fixedProjectId?: string;
  item: ProjectInventoryItem | null;
  onClose: () => void;
}) {
  const { addProjectStock, updateProjectStock } = useLiveStore();
  const [projectId, setProjectId] = useState(item?.projectId ?? fixedProjectId ?? projects[0]?.id ?? "");
  const [name, setName] = useState(item?.name ?? "");
  const [unit, setUnit] = useState(item?.unit ?? "pcs");
  const [quantity, setQuantity] = useState(item ? String(item.quantity) : "");
  const [note, setNote] = useState(item?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const customUnit = unit !== "" && !UNITS.includes(unit);

  const save = async () => {
    const qty = Number(quantity.replace(",", "."));
    if (!projectId) {
      setError("Pick a project.");
      return;
    }
    if (item) {
      const problem = editProjectStockProblem(item, { name, unit, quantity: qty });
      if (problem) {
        setError(problem);
        return;
      }
    } else if (!name.trim() || !unit.trim() || !Number.isFinite(qty) || qty <= 0) {
      setError("Enter item name, unit, and a quantity above 0.");
      return;
    }

    setBusy(true);
    const projectName = projects.find(p => p.id === projectId)?.name ?? "project";
    const result = await attempt(
      item ? `Edited project stock "${item.name}"` : `Added project stock "${name.trim()}" (${qty} ${unit})`,
      () =>
        item
          ? updateProjectStock(item.id, { name, unit, quantity: qty, note })
          : addProjectStock({ projectId, name, unit, quantity: qty, note }).then(() => undefined),
      {
        targetType: "inventory",
        targetId: item?.id,
        changes: item
          ? describeChanges([
              { label: "item", before: item.name, after: name.trim() },
              { label: "quantity", before: item.quantity, after: qty },
              { label: "unit", before: item.unit, after: unit.trim() },
              { label: "note", before: item.note, after: note.trim() },
            ])
          : describeFields([
              { label: "project", value: projectName },
              { label: "item", value: name.trim() },
              { label: "quantity", value: `${qty} ${unit.trim()}` },
            ]),
      }
    );
    setBusy(false);
    if (result) {
      toast.success(item ? "Project stock updated" : "Project stock added");
      onClose();
    }
  };

  return (
    <div className="flex max-h-[88dvh] flex-col">
      <div className="shrink-0 border-b border-border px-5 py-4 pr-12">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
            <Package className="size-5" />
          </span>
          <div>
            <DialogTitle>{item ? "Edit project stock" : "Add project stock"}</DialogTitle>
            <DialogDescription className="mt-0.5">
              {item
                ? `Currently ${formatQuantity(item.allocatedQuantity)} ${item.unit} allocated to sites (${formatQuantity(item.usedQuantity)} used).`
                : "Stock starts at project level and is allocated to sites from here."}
            </DialogDescription>
          </div>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 scrollbar-thin">
        {!item && !fixedProjectId && projects.length > 0 && (
          <Field label="Project">
            <div className="flex flex-wrap gap-2">
              {projects.map(p => (
                <ChoiceChip key={p.id} selected={projectId === p.id} onClick={() => setProjectId(p.id)}>
                  <EntityName kind="project">{p.name}</EntityName>
                </ChoiceChip>
              ))}
            </div>
          </Field>
        )}

        <Field label="Item">
          <TextInput
            value={name}
            onChange={e => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder="e.g. Cement (OPC 53)"
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
          <Field label="Quantity">
            <TextInput
              inputMode="decimal"
              value={quantity}
              onChange={e => {
                setQuantity(e.target.value);
                setError(null);
              }}
              placeholder="0"
              className="text-base font-semibold"
            />
          </Field>
          <Field label="Unit">
            <div className="flex flex-wrap gap-1.5">
              {UNITS.map(u => (
                <ChoiceChip key={u} selected={unit === u} onClick={() => setUnit(u)}>
                  {u}
                </ChoiceChip>
              ))}
            </div>
            <TextInput
              placeholder="Other unit…"
              value={customUnit ? unit : ""}
              onChange={e => setUnit(e.target.value)}
              className="mt-2 h-9"
            />
          </Field>
        </div>

        <Field label="Description / source (optional)">
          <Textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="Supplier, batch, or notes…"
            rows={2}
          />
        </Field>

        {error && <p className="text-sm font-medium text-danger">{error}</p>}
      </div>

      <div className="flex shrink-0 gap-2 border-t border-border bg-muted/30 px-5 py-3.5">
        <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="button" className="flex-1 rounded-xl" onClick={save} disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} {item ? "Save changes" : "Add stock"}
        </Button>
      </div>
    </div>
  );
}

/** Allocate project stock to a site, or edit an existing allocation (admin & superadmin). */
export function SiteAllocationDialog({
  open,
  onOpenChange,
  sites,
  items,
  fixedSiteId,
  fixedProjectItemId,
  allocation,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  sites: Site[];
  items: ProjectInventoryItem[];
  fixedSiteId?: string;
  fixedProjectItemId?: string;
  allocation?: SiteInventoryAllocation | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[580px]">
        {open && (
          <SiteAllocationForm
            key={allocation?.id ?? `alloc-${fixedSiteId ?? "any"}-${fixedProjectItemId ?? "any"}`}
            sites={sites}
            items={items}
            fixedSiteId={fixedSiteId}
            fixedProjectItemId={fixedProjectItemId}
            allocation={allocation ?? null}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SiteAllocationForm({
  sites,
  items,
  fixedSiteId,
  fixedProjectItemId,
  allocation,
  onClose,
}: {
  sites: Site[];
  items: ProjectInventoryItem[];
  fixedSiteId?: string;
  fixedProjectItemId?: string;
  allocation: SiteInventoryAllocation | null;
  onClose: () => void;
}) {
  const {
    projects,
    sites: liveSites,
    siteInventory,
    allocateProjectStock,
    updateSiteAllocation,
    createSite,
    setSiteProject,
  } = useLiveStore();

  const availableProjects = useMemo(() => {
    const map = new Map<string, { project: Project; freeCount: number; totalCount: number }>();
    for (const item of items) {
      const proj = projects.find(p => p.id === item.projectId);
      if (!proj) continue;
      const entry = map.get(proj.id) ?? { project: proj, freeCount: 0, totalCount: 0 };
      entry.totalCount += 1;
      if (availableToAllocate(item) > 0) entry.freeCount += 1;
      map.set(proj.id, entry);
    }
    return [...map.values()].sort(
      (a, b) => Number(b.freeCount > 0) - Number(a.freeCount > 0) || a.project.name.localeCompare(b.project.name)
    );
  }, [items, projects]);

  const fixedItemObj = fixedProjectItemId ? items.find(i => i.id === fixedProjectItemId) : undefined;
  const fixedSiteObj = fixedSiteId ? sites.find(s => s.id === fixedSiteId) : undefined;
  const initialProjectId =
    allocation?.projectId ??
    fixedItemObj?.projectId ??
    fixedSiteObj?.projectId ??
    availableProjects.find(p => p.freeCount > 0)?.project.id ??
    availableProjects[0]?.project.id ??
    items[0]?.projectId ??
    "";

  const [selectedProjectId, setSelectedProjectId] = useState(initialProjectId);

  const projectItems = useMemo(() => {
    const scoped = selectedProjectId ? items.filter(i => i.projectId === selectedProjectId) : items;
    return [...scoped].sort(
      (a, b) =>
        Number(availableToAllocate(b) > 0) - Number(availableToAllocate(a) > 0) ||
        a.name.localeCompare(b.name)
    );
  }, [items, selectedProjectId]);

  const [itemId, setItemId] = useState(
    allocation?.projectItemId ??
      fixedProjectItemId ??
      projectItems.find(i => availableToAllocate(i) > 0)?.id ??
      projectItems[0]?.id ??
      ""
  );
  const [itemSearch, setItemSearch] = useState("");

  const selectedItem = items.find(i => i.id === itemId) ?? projectItems.find(i => i.id === itemId);
  const activeProjectId = selectedItem?.projectId ?? selectedProjectId;
  const activeProject = projects.find(p => p.id === activeProjectId);

  const projectSites = useMemo(() => {
    const pool = !fixedSiteId && liveSites.length > 0 ? liveSites : sites;
    return activeProjectId ? pool.filter(s => s.projectId === activeProjectId) : pool;
  }, [fixedSiteId, liveSites, sites, activeProjectId]);

  const unassignedSites = useMemo(
    () => liveSites.filter(s => canAttachSiteToProject(s)),
    [liveSites]
  );

  const [siteId, setSiteId] = useState(
    allocation?.siteId ?? fixedSiteId ?? projectSites[0]?.id ?? ""
  );
  const [quantity, setQuantity] = useState(allocation ? String(allocation.quantity) : "");
  const [usedQuantity, setUsedQuantity] = useState(allocation ? String(allocation.usedQuantity) : "0");
  const [note, setNote] = useState(allocation?.supervisorNote ?? "");
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Inline "Add site to project" state inside the allocation workflow
  const [inlineAddOpen, setInlineAddOpen] = useState(false);
  const [inlineAddMode, setInlineAddMode] = useState<"existing" | "new">(
    unassignedSites.length > 0 ? "existing" : "new"
  );
  const [inlineSiteId, setInlineSiteId] = useState(unassignedSites[0]?.id ?? "");
  const [inlineNewName, setInlineNewName] = useState("");
  const [inlineNewManager, setInlineNewManager] = useState("");
  const [inlineNewStatus, setInlineNewStatus] = useState<Extract<SiteStatus, "planning" | "active">>("active");
  const [inlineAddError, setInlineAddError] = useState<string | null>(null);
  const [inlineAddBusy, setInlineAddBusy] = useState(false);

  useEffect(() => {
    if (!allocation && !fixedSiteId && !projectSites.some(s => s.id === siteId)) {
      setSiteId(projectSites[0]?.id ?? "");
    }
  }, [allocation, fixedSiteId, projectSites, siteId]);

  const filteredProjectItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return projectItems;
    return projectItems.filter(i =>
      [i.name, i.unit, i.note ?? ""].some(text => text.toLowerCase().includes(q))
    );
  }, [projectItems, itemSearch]);

  const selectProject = (nextProjId: string) => {
    setSelectedProjectId(nextProjId);
    setItemSearch("");
    setError(null);
    setSuccessNotice(null);
    setQuantity("");
    setInlineAddOpen(false);
    setInlineAddError(null);
    const nextItems = items
      .filter(i => i.projectId === nextProjId)
      .sort((a, b) => Number(availableToAllocate(b) > 0) - Number(availableToAllocate(a) > 0));
    setItemId(nextItems[0]?.id ?? "");
    if (!fixedSiteId) {
      const pool = liveSites.length > 0 ? liveSites : sites;
      const nextSite = pool.find(s => s.projectId === nextProjId);
      setSiteId(nextSite?.id ?? "");
    }
  };

  const openInlineAdd = () => {
    setInlineAddMode(unassignedSites.length > 0 ? "existing" : "new");
    setInlineSiteId(unassignedSites[0]?.id ?? "");
    setInlineNewName("");
    setInlineNewManager("");
    setInlineAddError(null);
    setInlineAddOpen(prev => !prev);
  };

  const submitInlineSite = async () => {
    if (!activeProjectId) {
      setInlineAddError("Pick a project first.");
      return;
    }
    const projectLabel = activeProject?.name ?? "project";

    if (inlineAddMode === "existing") {
      const target = unassignedSites.find(s => s.id === inlineSiteId);
      if (!target) {
        setInlineAddError("Select an unassigned site to attach.");
        return;
      }
      setInlineAddBusy(true);
      const outcome = await attempt(
        `Added "${target.name}" to ${projectLabel}`,
        () => setSiteProject(target.id, activeProjectId),
        { targetType: "site", targetId: target.id, note: projectLabel }
      );
      setInlineAddBusy(false);
      if (!outcome) return;
      setSiteId(target.id);
      setInlineAddOpen(false);
      setError(null);
      setSuccessNotice(`Added "${target.name}" to ${projectLabel}.`);
      toast.success(`${target.name} added to ${projectLabel}`);
      return;
    }

    const nameErr = siteNameProblem(inlineNewName, liveSites);
    if (nameErr) {
      setInlineAddError(nameErr);
      return;
    }
    const trimmedName = inlineNewName.trim();
    const trimmedManager = inlineNewManager.trim();
    setInlineAddBusy(true);
    const outcome = await attempt(
      `Creating site "${trimmedName}" under ${projectLabel}`,
      () =>
        createSite({
          name: trimmedName,
          projectId: activeProjectId,
          manager: trimmedManager,
          status: inlineNewStatus,
          color: SITE_COLORS[liveSites.length % SITE_COLORS.length],
          crewIds: [],
        }),
      {
        targetType: "site",
        note: trimmedName,
        changes: describeFields([
          { label: "name", value: trimmedName },
          { label: "project", value: projectLabel },
          { label: "status", value: inlineNewStatus },
        ]),
      }
    );
    setInlineAddBusy(false);
    if (!outcome) return;
    setSiteId(outcome.value);
    setInlineAddOpen(false);
    setError(null);
    setSuccessNotice(`Created "${trimmedName}" under ${projectLabel}.`);
    toast.success(`${trimmedName} added to ${projectLabel}`);
  };

  const siteAllocCountBySiteId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const alloc of siteInventory) {
      counts.set(alloc.siteId, (counts.get(alloc.siteId) ?? 0) + 1);
    }
    return counts;
  }, [siteInventory]);

  const existingSiteItemTotal = useMemo(() => {
    if (!siteId || !itemId || allocation) return 0;
    return siteInventory
      .filter(a => a.siteId === siteId && a.projectItemId === itemId)
      .reduce((sum, a) => sum + a.quantity, 0);
  }, [siteInventory, siteId, itemId, allocation]);

  const maxAllowed =
    allocation && selectedItem
      ? availableToAllocate(selectedItem) + allocation.quantity
      : selectedItem
        ? availableToAllocate(selectedItem)
        : 0;

  const unitLabel = selectedItem?.unit ?? allocation?.unit ?? "";
  const parsedQty = Number(quantity.replace(",", "."));
  const parsedUsed = Number((usedQuantity || "0").replace(",", "."));
  const hasTypedQty = quantity.trim() !== "";

  const liveCreateProblem =
    !allocation && selectedItem && hasTypedQty ? allocationProblem(maxAllowed, parsedQty) : null;
  const previewQty =
    !allocation && Number.isFinite(parsedQty) && parsedQty > 0 && parsedQty <= maxAllowed + EPSILON
      ? parsedQty
      : 0;

  const selectedSiteName = sites.find(s => s.id === siteId)?.name ?? "Selected site";
  const otherFreeItems = projectItems.filter(i => i.id !== itemId && availableToAllocate(i) > 0);
  const canAllocateAnother =
    !allocation &&
    !fixedProjectItemId &&
    (otherFreeItems.length > 0 || (maxAllowed > 0 && previewQty < maxAllowed - EPSILON));

  const save = async (keepOpen: boolean) => {
    if (!selectedItem) {
      setError("Pick a project stock item.");
      return;
    }
    if (!siteId) {
      setError("Pick a destination site.");
      return;
    }
    if (allocation) {
      const problem = editSiteAllocationProblem(allocation, selectedItem, {
        quantity: parsedQty,
        usedQuantity: parsedUsed,
      });
      if (problem) {
        setError(problem);
        return;
      }
    } else {
      const problem = allocationProblem(maxAllowed, parsedQty);
      if (problem) {
        setError(problem);
        return;
      }
    }

    const siteName = sites.find(s => s.id === siteId)?.name ?? "site";
    setBusy(true);
    setSuccessNotice(null);
    const result = await attempt(
      allocation
        ? `Edited site allocation "${allocation.name}" at ${siteName}`
        : `Allocated ${parsedQty} ${selectedItem.unit} ${selectedItem.name} to ${siteName}`,
      () =>
        allocation
          ? updateSiteAllocation(allocation.id, {
              quantity: parsedQty,
              usedQuantity: parsedUsed,
              siteId,
              note,
            })
          : allocateProjectStock({ projectItemId: itemId, siteId, quantity: parsedQty }).then(() => undefined),
      {
        targetType: "inventory",
        targetId: allocation?.id,
        changes: allocation
          ? describeChanges([
              { label: "allocated", before: allocation.quantity, after: parsedQty },
              { label: "used", before: allocation.usedQuantity, after: parsedUsed },
              {
                label: "site",
                before: sites.find(s => s.id === allocation.siteId)?.name,
                after: siteName,
              },
              { label: "note", before: allocation.supervisorNote, after: note.trim() },
            ])
          : describeFields([
              { label: "item", value: selectedItem.name },
              { label: "quantity", value: `${parsedQty} ${selectedItem.unit}` },
              { label: "site", value: siteName },
            ]),
      }
    );
    setBusy(false);
    if (!result) return;

    toast.success(allocation ? "Site allocation updated" : "Stock allocated to site");
    if (keepOpen && !allocation) {
      setSuccessNotice(`Allocated ${formatQuantity(parsedQty)} ${selectedItem.unit} ${selectedItem.name} to ${siteName}.`);
      setQuantity("");
      setError(null);
      if (parsedQty >= maxAllowed - EPSILON && otherFreeItems.length > 0) {
        setItemId(otherFreeItems[0].id);
      }
      return;
    }
    onClose();
  };

  return (
    <div className="flex max-h-[88dvh] flex-col">
      {/* Pinned header (stays visible with Close X button) */}
      <div className="shrink-0 border-b border-border px-5 py-4 pr-12">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
            <Boxes className="size-5" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="leading-snug">
              {allocation ? `Edit allocation — ${allocation.name}` : "Allocate stock to site"}
            </DialogTitle>
            <DialogDescription className="mt-0.5">
              {allocation
                ? `Up to ${formatQuantity(maxAllowed)} ${unitLabel} available from ${activeProject?.name ?? "project"} stock.`
                : activeProject && (fixedProjectItemId || fixedSiteId || availableProjects.length <= 1)
                  ? `${activeProject.name}${fixedSiteObj ? ` · ${fixedSiteObj.name}` : ""} · caps site consumption at this amount.`
                  : "Pick project, destination site, item, and quantity to allocate."}
            </DialogDescription>
          </div>
        </div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 scrollbar-thin">
        {allocation && (
          <SupervisorUpdateBadge item={allocation} collectionName="siteInventory" id={allocation.id} />
        )}

        {successNotice && (
          <div className="flex items-center gap-2 rounded-xl border border-primary/25 bg-accent/60 px-3 py-2 text-xs font-semibold text-primary">
            <Check className="size-4 shrink-0" />
            <span>{successNotice}</span>
          </div>
        )}

        {/* Step 1: Project selector (only shown when > 1 project and not pre-scoped) */}
        {!allocation && !fixedProjectItemId && !fixedSiteId && availableProjects.length > 1 && (
          <Field label="1. Project">
            <div className="flex flex-wrap gap-2">
              {availableProjects.map(({ project, freeCount }) => (
                <ChoiceChip
                  key={project.id}
                  selected={activeProjectId === project.id}
                  onClick={() => selectProject(project.id)}
                >
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: project.color }}
                  />
                  <span><EntityName kind="project">{project.name}</EntityName></span>
                  <span className="opacity-75">· {freeCount} free</span>
                </ChoiceChip>
              ))}
            </div>
          </Field>
        )}

        {/* Step 2: Destination site */}
        {!fixedSiteId && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                {allocation
                  ? "Destination site"
                  : availableProjects.length > 1 && !fixedProjectItemId
                    ? "2. Destination site"
                    : "1. Destination site"}
              </span>
              {activeProjectId && (
                <button
                  type="button"
                  onClick={openInlineAdd}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-primary/40 bg-accent/40 px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-accent"
                >
                  <Plus className="size-3.5" />
                  {inlineAddOpen ? "Hide add site" : "Add site (new / existing)"}
                </button>
              )}
            </div>

            {projectSites.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning-soft/50 px-3 py-2.5 text-xs font-medium text-warning-foreground">
                <span>
                  No sites are attached to <EntityName kind="project">{activeProject?.name ?? "this project"}</EntityName> yet.
                </span>
                {activeProjectId && !inlineAddOpen && (
                  <Button type="button" size="sm" variant="outline" className="h-7 rounded-lg bg-card text-xs" onClick={openInlineAdd}>
                    <Plus className="size-3.5" /> Add site
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {projectSites.map(s => {
                  const allocCount = siteAllocCountBySiteId.get(s.id) ?? 0;
                  return (
                    <ChoiceChip
                      key={s.id}
                      selected={siteId === s.id}
                      onClick={() => {
                        setSiteId(s.id);
                        setError(null);
                      }}
                    >
                      <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} />
                      <span><EntityName kind="site">{s.name}</EntityName></span>
                      {allocCount > 0 && <span className="opacity-70">({allocCount})</span>}
                    </ChoiceChip>
                  );
                })}
              </div>
            )}

            {inlineAddOpen && activeProjectId && (
              <div className="space-y-3 rounded-xl border border-primary/25 bg-accent/25 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-primary">
                    Add site to <EntityName kind="project">{activeProject?.name ?? "project"}</EntityName>
                  </span>
                  <div className="flex gap-1 rounded-lg bg-muted p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setInlineAddMode("existing");
                        setInlineAddError(null);
                      }}
                      className={cn(
                        "rounded-md px-2.5 py-1 font-semibold transition-colors",
                        inlineAddMode === "existing"
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Existing ({unassignedSites.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInlineAddMode("new");
                        setInlineAddError(null);
                      }}
                      className={cn(
                        "rounded-md px-2.5 py-1 font-semibold transition-colors",
                        inlineAddMode === "new"
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      New site
                    </button>
                  </div>
                </div>

                {inlineAddMode === "existing" ? (
                  unassignedSites.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>No unassigned sites available right now.</span>
                      <button
                        type="button"
                        onClick={() => setInlineAddMode("new")}
                        className="font-semibold text-primary hover:underline"
                      >
                        Create a new site instead
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto scrollbar-thin">
                        {unassignedSites.map(s => (
                          <ChoiceChip
                            key={s.id}
                            selected={inlineSiteId === s.id}
                            onClick={() => {
                              setInlineSiteId(s.id);
                              setInlineAddError(null);
                            }}
                          >
                            <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} />
                            <span><EntityName kind="site">{s.name}</EntityName></span>
                          </ChoiceChip>
                        ))}
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 rounded-lg"
                          onClick={() => setInlineAddOpen(false)}
                          disabled={inlineAddBusy}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-8 rounded-lg"
                          onClick={submitInlineSite}
                          disabled={inlineAddBusy || !inlineSiteId}
                        >
                          {inlineAddBusy && <Loader2 className="animate-spin" />} Attach site
                        </Button>
                      </div>
                    </div>
                  )
                ) : (
                  <div className="space-y-2.5">
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <TextInput
                        value={inlineNewName}
                        onChange={e => {
                          setInlineNewName(e.target.value);
                          setInlineAddError(null);
                        }}
                        placeholder="Site name (e.g. Block B Foundation)"
                        className="h-9 bg-card text-sm"
                      />
                      <TextInput
                        value={inlineNewManager}
                        onChange={e => setInlineNewManager(e.target.value)}
                        placeholder="Site manager (optional)"
                        className="h-9 bg-card text-sm"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex gap-1.5">
                        {(["active", "planning"] as const).map(st => (
                          <ChoiceChip
                            key={st}
                            selected={inlineNewStatus === st}
                            onClick={() => setInlineNewStatus(st)}
                          >
                            {st === "active" ? "Active" : "Planning"}
                          </ChoiceChip>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 rounded-lg"
                          onClick={() => setInlineAddOpen(false)}
                          disabled={inlineAddBusy}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-8 rounded-lg"
                          onClick={submitInlineSite}
                          disabled={inlineAddBusy}
                        >
                          {inlineAddBusy && <Loader2 className="animate-spin" />} Create &amp; add
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {inlineAddError && <p className="text-xs font-medium text-danger">{inlineAddError}</p>}
              </div>
            )}
          </div>
        )}

        {/* Step 3: Project stock item picker (create mode) */}
        {!allocation && (
          fixedProjectItemId && selectedItem ? (
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  <Package className="size-4 text-primary" />
                  <span>{selectedItem.name}</span>
                </div>
                <span className="text-xs font-semibold tabular-nums text-primary">
                  {formatQuantity(maxAllowed)} {selectedItem.unit} unallocated
                </span>
              </div>
              <InventoryProgressBar
                total={selectedItem.quantity}
                used={selectedItem.usedQuantity}
                allocated={selectedItem.allocatedQuantity}
                className="mt-2"
              />
            </div>
          ) : (
            <Field
              label={
                fixedSiteId
                  ? "1. Select item to allocate"
                  : availableProjects.length > 1
                    ? "3. Select project item"
                    : "2. Select project item"
              }
            >
              {projectItems.length === 0 ? (
                <p className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
                  No project stock available to allocate yet.
                </p>
              ) : (
                <div className="overflow-hidden rounded-xl border border-border bg-card">
                  {projectItems.length > 4 && (
                    <div className="relative border-b border-border bg-muted/20 px-3 py-2">
                      <Search className="pointer-events-none absolute top-1/2 left-5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                      <input
                        type="text"
                        value={itemSearch}
                        onChange={e => setItemSearch(e.target.value)}
                        placeholder="Search project stock items…"
                        className="h-7 w-full bg-transparent pr-6 pl-6 text-xs outline-none placeholder:text-muted-foreground"
                      />
                      {itemSearch && (
                        <button
                          type="button"
                          onClick={() => setItemSearch("")}
                          className="absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          aria-label="Clear item search"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="max-h-48 divide-y overflow-y-auto scrollbar-thin">
                    {filteredProjectItems.length === 0 ? (
                      <p className="px-3 py-3 text-xs text-muted-foreground">No items match &ldquo;{itemSearch}&rdquo;.</p>
                    ) : (
                      filteredProjectItems.map(value => {
                        const free = availableToAllocate(value);
                        const disabled = free <= 0;
                        const selected = itemId === value.id;
                        return (
                          <button
                            key={value.id}
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              setItemId(value.id);
                              setQuantity("");
                              setError(null);
                            }}
                            className={cn(
                              "flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors",
                              selected ? "bg-accent/70" : "hover:bg-muted/40",
                              disabled && "cursor-not-allowed opacity-50 hover:bg-transparent"
                            )}
                          >
                            <span
                              className={cn(
                                "flex size-5 shrink-0 items-center justify-center rounded-full border",
                                selected
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-background"
                              )}
                            >
                              {selected && <Check className="size-3" strokeWidth={3} />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-semibold">{value.name}</span>
                                <span
                                  className={cn(
                                    "shrink-0 text-xs font-semibold tabular-nums",
                                    disabled ? "text-muted-foreground" : "text-primary"
                                  )}
                                >
                                  {disabled ? "Fully allocated" : `${formatQuantity(free)} ${value.unit} free`}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-2">
                                <InventoryProgressBar
                                  total={value.quantity}
                                  used={value.usedQuantity}
                                  allocated={value.allocatedQuantity}
                                  className="flex-1"
                                />
                                <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                                  {formatQuantity(value.allocatedQuantity)}/{formatQuantity(value.quantity)}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </Field>
          )
        )}

        {/* Step 4: Quantity + Quick Presets (create) or Edit fields */}
        <div className={cn("grid gap-4", allocation && "sm:grid-cols-2")}>
          <Field
            label={
              allocation
                ? `Allocated (${unitLabel})`
                : `Quantity to allocate${unitLabel ? ` (${unitLabel})` : ""}`
            }
            hint={`Max ${formatQuantity(maxAllowed)} ${unitLabel}`}
          >
            <div className="space-y-2">
              <div className="relative">
                <TextInput
                  inputMode="decimal"
                  value={quantity}
                  onChange={e => {
                    setQuantity(e.target.value);
                    setError(null);
                  }}
                  placeholder="0"
                  className="pr-16 text-base font-semibold"
                />
                {unitLabel && (
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                    {unitLabel}
                  </span>
                )}
              </div>

              {maxAllowed > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {(allocation ? [1] : [0.25, 0.5, 0.75, 1]).map(frac => {
                    const preset = presetQuantity(maxAllowed, frac);
                    const label = frac === 1 ? `Max (${formatQuantity(preset)})` : `${Math.round(frac * 100)}%`;
                    const isCurrent = Number(quantity) === preset && preset > 0;
                    return (
                      <button
                        key={frac}
                        type="button"
                        onClick={() => {
                          setQuantity(String(preset));
                          setError(null);
                        }}
                        className={cn(
                          "rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors",
                          isCurrent
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-muted/40 text-foreground hover:bg-accent"
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </Field>

          {allocation && (
            <Field label={`Used (${allocation.unit})`} hint="Values above allocated show as negative remaining">
              <TextInput
                inputMode="decimal"
                value={usedQuantity}
                onChange={e => {
                  setUsedQuantity(e.target.value);
                  setError(null);
                }}
                className="text-base font-semibold"
              />
            </Field>
          )}
        </div>

        {/* Live allocation / edit preview */}
        {selectedItem && siteId && (
          <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
            {allocation ? (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span>Site balance after save</span>
                  <span
                    className={cn(
                      "tabular-nums",
                      Number.isFinite(parsedQty) && Number.isFinite(parsedUsed) && parsedQty - parsedUsed < 0
                        ? "text-danger"
                        : "text-primary"
                    )}
                  >
                    {Number.isFinite(parsedQty) && Number.isFinite(parsedUsed)
                      ? (() => {
                          const nextBal = Math.round((parsedQty - parsedUsed) * 1000) / 1000;
                          return nextBal < 0
                            ? `${formatQuantity(nextBal)} ${allocation.unit} at ${selectedSiteName}`
                            : `${formatQuantity(nextBal)} ${allocation.unit} left at ${selectedSiteName}`;
                        })()
                      : "Enter valid numbers"}
                  </span>
                </div>
                <InventoryProgressBar
                  total={Number.isFinite(parsedQty) ? Math.max(0, parsedQty) : allocation.quantity}
                  used={Number.isFinite(parsedUsed) ? Math.max(0, parsedUsed) : allocation.usedQuantity}
                />
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                    <FolderKanban className="size-3.5 text-primary" />
                    Pool after allocation
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
                    {formatQuantity(maxAllowed)}
                    <ArrowRight className="size-3 text-muted-foreground" />
                    <span className="text-primary">
                      {formatQuantity(Math.max(0, maxAllowed - previewQty))} {selectedItem.unit} free
                    </span>
                  </span>
                </div>
                <InventoryProgressBar
                  total={selectedItem.quantity}
                  used={selectedItem.usedQuantity}
                  allocated={selectedItem.allocatedQuantity + previewQty}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="size-3.5" />
                    {selectedSiteName}
                  </span>
                  <span>
                    {previewQty > 0
                      ? `+${formatQuantity(previewQty)} ${selectedItem.unit}`
                      : "Enter quantity above"}
                    {existingSiteItemTotal > 0 && ` · currently ${formatQuantity(existingSiteItemTotal)} allocated`}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {allocation && (
          <Field label="Site / supervisor note (optional)">
            <Textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={2}
              placeholder="Notes about this allocation…"
            />
          </Field>
        )}

        {(error || liveCreateProblem) && (
          <p className="text-sm font-medium text-danger">{error ?? liveCreateProblem}</p>
        )}
      </div>

      {/* Pinned footer */}
      <div className="flex shrink-0 flex-wrap gap-2 border-t border-border bg-muted/30 px-5 py-3.5">
        <Button type="button" variant="outline" className="rounded-xl" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <div className="flex flex-1 justify-end gap-2">
          {canAllocateAnother && (
            <Button
              type="button"
              variant="outline"
              className="rounded-xl bg-card"
              onClick={() => save(true)}
              disabled={busy || !itemId || !siteId || maxAllowed <= 0 || Boolean(liveCreateProblem)}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Plus className="size-4" />}
              Allocate &amp; another
            </Button>
          )}
          <Button
            type="button"
            className="min-w-28 rounded-xl"
            onClick={() => save(false)}
            disabled={busy || !itemId || !siteId || (!allocation && (maxAllowed <= 0 || Boolean(liveCreateProblem)))}
          >
            {busy && <Loader2 className="animate-spin" />} {allocation ? "Save changes" : "Allocate"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Add an existing unassigned site or create a new site under a project. */
export function AddSiteToProjectDialog({
  open,
  onOpenChange,
  fixedProjectId,
  onSiteAdded,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  fixedProjectId?: string;
  onSiteAdded?: (siteId: string, projectId: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[520px]">
        {open && (
          <AddSiteToProjectForm
            key={`add-site-${fixedProjectId ?? "any"}`}
            fixedProjectId={fixedProjectId}
            onSiteAdded={onSiteAdded}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function AddSiteToProjectForm({
  fixedProjectId,
  onSiteAdded,
  onClose,
}: {
  fixedProjectId?: string;
  onSiteAdded?: (siteId: string, projectId: string) => void;
  onClose: () => void;
}) {
  const { projects, sites, createSite, setSiteProject } = useLiveStore();
  const [projectId, setProjectId] = useState(fixedProjectId ?? projects[0]?.id ?? "");

  const unassignedSites = useMemo(
    () => sites.filter(s => canAttachSiteToProject(s)),
    [sites]
  );

  const [mode, setMode] = useState<"existing" | "new">(
    unassignedSites.length > 0 ? "existing" : "new"
  );
  const [search, setSearch] = useState("");
  const [selectedSiteId, setSelectedSiteId] = useState(unassignedSites[0]?.id ?? "");

  const [name, setName] = useState("");
  const [manager, setManager] = useState("");
  const [status, setStatus] = useState<Extract<SiteStatus, "planning" | "active">>("active");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const targetProject = projects.find(p => p.id === projectId);
  const filteredUnassigned = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return unassignedSites;
    return unassignedSites.filter(s =>
      [s.name, s.code, s.manager ?? ""].some(text => text.toLowerCase().includes(q))
    );
  }, [unassignedSites, search]);

  const submit = async () => {
    if (!projectId) {
      setError("Select a project first.");
      return;
    }
    const projectLabel = targetProject?.name ?? "project";

    if (mode === "existing") {
      const site = unassignedSites.find(s => s.id === selectedSiteId);
      if (!site) {
        setError("Pick an unassigned site to add.");
        return;
      }
      setBusy(true);
      const outcome = await attempt(
        `Added "${site.name}" to ${projectLabel}`,
        () => setSiteProject(site.id, projectId),
        { targetType: "site", targetId: site.id, note: projectLabel }
      );
      setBusy(false);
      if (!outcome) return;
      toast.success(`${site.name} added to ${projectLabel}`);
      onSiteAdded?.(site.id, projectId);
      onClose();
      return;
    }

    const nameErr = siteNameProblem(name, sites);
    if (nameErr) {
      setError(nameErr);
      return;
    }
    const trimmedName = name.trim();
    const trimmedManager = manager.trim();
    setBusy(true);
    const outcome = await attempt(
      `Creating site "${trimmedName}" under ${projectLabel}`,
      () =>
        createSite({
          name: trimmedName,
          projectId,
          manager: trimmedManager,
          status,
          color: SITE_COLORS[sites.length % SITE_COLORS.length],
          crewIds: [],
        }),
      {
        targetType: "site",
        note: trimmedName,
        changes: describeFields([
          { label: "name", value: trimmedName },
          { label: "project", value: projectLabel },
          { label: "status", value: status },
          { label: "manager", value: trimmedManager || "None" },
        ]),
      }
    );
    setBusy(false);
    if (!outcome) return;
    toast.success(`${trimmedName} created & added to ${projectLabel}`);
    onSiteAdded?.(outcome.value, projectId);
    onClose();
  };

  return (
    <div className="flex max-h-[88dvh] flex-col">
      <div className="shrink-0 border-b border-border px-5 py-4 pr-12">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
            <Building2 className="size-5" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="leading-snug">Add site to project</DialogTitle>
            <DialogDescription className="mt-0.5">
              {fixedProjectId && targetProject
                ? `Attach an unassigned site or create a new site under ${targetProject.name}.`
                : "Attach an existing unassigned site or create a new site under a project."}
            </DialogDescription>
          </div>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 scrollbar-thin">
        {!fixedProjectId && projects.length > 0 && (
          <Field label="Project">
            <div className="flex flex-wrap gap-2">
              {projects.map(p => (
                <ChoiceChip
                  key={p.id}
                  selected={projectId === p.id}
                  onClick={() => {
                    setProjectId(p.id);
                    setError(null);
                  }}
                >
                  <span className="size-2 rounded-full" style={{ backgroundColor: p.color }} />
                  <span><EntityName kind="project">{p.name}</EntityName></span>
                </ChoiceChip>
              ))}
            </div>
          </Field>
        )}

        <div>
          <SegmentedControl
            size="sm"
            value={mode}
            onChange={v => {
              setMode(v);
              setError(null);
            }}
            options={[
              { value: "existing", label: "Existing site", count: unassignedSites.length },
              { value: "new", label: "New site" },
            ]}
          />
        </div>

        {mode === "existing" ? (
          unassignedSites.length === 0 ? (
            <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
              <p>All existing sites are already assigned to projects (a site can belong to one project at most).</p>
              <Button type="button" variant="outline" size="sm" className="rounded-lg" onClick={() => setMode("new")}>
                <Plus className="size-4" /> Create a new site instead
              </Button>
            </div>
          ) : (
            <Field label="Unassigned sites" hint="A site can belong to one project at a time.">
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                {unassignedSites.length > 4 && (
                  <div className="relative border-b border-border bg-muted/20 px-3 py-2">
                    <Search className="pointer-events-none absolute top-1/2 left-5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="text"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="Search unassigned sites…"
                      className="h-7 w-full bg-transparent pr-6 pl-6 text-xs outline-none placeholder:text-muted-foreground"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch("")}
                        className="absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        aria-label="Clear site search"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                )}
                <div className="max-h-56 divide-y overflow-y-auto scrollbar-thin">
                  {filteredUnassigned.length === 0 ? (
                    <p className="px-3 py-3 text-xs text-muted-foreground">No sites match &ldquo;{search}&rdquo;.</p>
                  ) : (
                    filteredUnassigned.map(s => {
                      const selected = selectedSiteId === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setSelectedSiteId(s.id);
                            setError(null);
                          }}
                          className={cn(
                            "flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors",
                            selected ? "bg-accent/70" : "hover:bg-muted/40"
                          )}
                        >
                          <span
                            className={cn(
                              "flex size-5 shrink-0 items-center justify-center rounded-full border",
                              selected
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background"
                            )}
                          >
                            {selected && <Check className="size-3" strokeWidth={3} />}
                          </span>
                          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold"><EntityName kind="site">{s.name}</EntityName></div>
                            <div className="text-xs text-muted-foreground capitalize">
                              {s.code} · {s.status}
                              {s.manager ? ` · ${s.manager}` : ""}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </Field>
          )
        ) : (
          <div className="space-y-4">
            <Field label="Site name">
              <TextInput
                autoFocus
                value={name}
                onChange={e => {
                  setName(e.target.value);
                  setError(null);
                }}
                placeholder="e.g. Sector 75 · Phase 2"
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Status">
                <div className="flex flex-wrap gap-2">
                  {(["active", "planning"] as const).map(st => (
                    <ChoiceChip key={st} selected={status === st} onClick={() => setStatus(st)}>
                      {st === "active" ? "Active" : "Planning"}
                    </ChoiceChip>
                  ))}
                </div>
              </Field>
              <Field label="Site manager (optional)">
                <TextInput
                  value={manager}
                  onChange={e => setManager(e.target.value)}
                  placeholder="Name"
                />
              </Field>
            </div>
          </div>
        )}

        {error && <p className="text-sm font-medium text-danger">{error}</p>}
      </div>

      <div className="flex shrink-0 gap-2 border-t border-border bg-muted/30 px-5 py-3.5">
        <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="button"
          className="flex-1 rounded-xl"
          onClick={submit}
          disabled={busy || !projectId || (mode === "existing" && !selectedSiteId)}
        >
          {busy && <Loader2 className="animate-spin" />}
          {mode === "existing" ? "Attach site" : "Create & add site"}
        </Button>
      </div>
    </div>
  );
}

/** Record usage against an allocated site item with optional proof photo thumbnails. */
export function InventoryUsageDialog({
  open,
  onOpenChange,
  allocations,
  photos,
  sites,
  actor,
  initialAllocationId,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  allocations: SiteInventoryAllocation[];
  photos: SitePhoto[];
  sites: Site[];
  actor: { id: string; name: string; role: "admin" };
  initialAllocationId?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[540px]">
        {open && (
          <InventoryUsageForm
            key={initialAllocationId ?? "usage"}
            allocations={allocations}
            photos={photos}
            sites={sites}
            actor={actor}
            initialAllocationId={initialAllocationId}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function InventoryUsageForm({
  allocations,
  photos,
  sites,
  actor,
  initialAllocationId,
  onClose,
}: {
  allocations: SiteInventoryAllocation[];
  photos: SitePhoto[];
  sites: Site[];
  actor: { id: string; name: string; role: "admin" };
  initialAllocationId?: string;
  onClose: () => void;
}) {
  const { recordInventoryUsage } = useLiveStore();
  const [allocationId, setAllocationId] = useState(
    initialAllocationId ?? allocations[0]?.id ?? ""
  );
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [proof, setProof] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const allocation = allocations.find(a => a.id === allocationId);
  const sitePhotos = useMemo(
    () => (allocation ? photos.filter(p => p.siteId === allocation.siteId).slice(0, 12) : []),
    [photos, allocation]
  );
  const siteName = (siteId: string) => sites.find(s => s.id === siteId)?.name ?? "Site";
  const parsedQty = Number(quantity.replace(",", "."));
  const currentBalance = allocation ? availableAtSite(allocation) : 0;
  const projectedBalance =
    allocation && Number.isFinite(parsedQty) && parsedQty > 0
      ? Math.round((currentBalance - parsedQty) * 1000) / 1000
      : currentBalance;
  const exceedsAllocated =
    allocation != null && Number.isFinite(parsedQty) && parsedQty > 0 && projectedBalance < -EPSILON;

  const save = async () => {
    if (!allocation || !Number.isFinite(parsedQty) || parsedQty <= 0) return;
    setBusy(true);
    const result = await attempt(
      `Recorded usage of ${parsedQty} ${allocation.unit} ${allocation.name}`,
      () => recordInventoryUsage({ allocationId, quantity: parsedQty, note, proofPhotoIds: proof }, actor),
      { targetType: "inventory", targetId: allocation.id }
    );
    setBusy(false);
    if (result) {
      toast.success("Usage recorded");
      onClose();
    }
  };

  return (
    <div className="flex max-h-[88dvh] flex-col">
      <div className="shrink-0 border-b border-border px-5 py-4 pr-12">
        <DialogTitle>Record usage</DialogTitle>
        <DialogDescription className="mt-0.5">
          Exceeding the site&apos;s allocation shows a warning and records a negative remaining count (- count).
        </DialogDescription>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 scrollbar-thin">
        <Field label="Allocated site item">
          <div className="flex flex-wrap gap-2">
            {allocations.map(value => {
              const bal = availableAtSite(value);
              return (
                <ChoiceChip
                  key={value.id}
                  selected={allocationId === value.id}
                  onClick={() => {
                    setAllocationId(value.id);
                    setProof([]);
                  }}
                >
                  {value.name} (<EntityName kind="site">{siteName(value.siteId)}</EntityName>) ·{" "}
                  <span className={cn(bal < 0 && "text-danger")}>
                    {bal < 0 ? formatQuantity(bal) : `${formatQuantity(bal)} left`} {value.unit}
                  </span>
                </ChoiceChip>
              );
            })}
          </div>
        </Field>

        <Field label={`Used now${allocation ? ` (${allocation.unit})` : ""}`}>
          <TextInput
            inputMode="decimal"
            value={quantity}
            onChange={e => setQuantity(e.target.value)}
            placeholder="0"
            className="text-base font-semibold"
          />
        </Field>

        {exceedsAllocated && allocation && (
          <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning-soft/60 px-3 py-2.5 text-xs font-medium text-warning-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>
              Exceeds allocated stock. Remaining balance will show as{" "}
              <strong className="text-danger">
                {formatQuantity(projectedBalance)} {allocation.unit}
              </strong>
              .
            </span>
          </div>
        )}

        <Field label="Description (optional)">
          <Textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="What was used and why?"
            rows={2}
          />
        </Field>

        <Field label="Proof photos" hint="Optional geotagged photos from this site.">
          {sitePhotos.length ? (
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {sitePhotos.map(photo => {
                const checked = proof.includes(photo.id);
                return (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() =>
                      setProof(prev => (checked ? prev.filter(id => id !== photo.id) : [...prev, photo.id]))
                    }
                    className={cn(
                      "relative aspect-square overflow-hidden rounded-lg border-2 transition-all",
                      checked ? "border-primary ring-2 ring-primary/30" : "border-border opacity-80 hover:opacity-100"
                    )}
                    title={photo.task || "Site photo"}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnail */}
                    <img src={photo.thumbUrl} alt="" className="size-full object-cover" />
                    {checked ? (
                      <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-white">
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    ) : (
                      <Camera className="absolute right-1 bottom-1 size-3 text-white drop-shadow" />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No site photos available for this site yet.</p>
          )}
        </Field>
      </div>

      <div className="flex shrink-0 gap-2 border-t border-border bg-muted/30 px-5 py-3.5">
        <Button type="button" variant="outline" className="flex-1 rounded-xl" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="button"
          className="flex-1 rounded-xl"
          disabled={busy || !allocationId || !Number.isFinite(parsedQty) || parsedQty <= 0}
          onClick={save}
        >
          {busy && <Loader2 className="animate-spin" />} Record usage
        </Button>
      </div>
    </div>
  );
}
