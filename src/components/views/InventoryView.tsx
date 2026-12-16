"use client";

import { EntityName } from "@/components/domain/EntityName";
import {
  AlertTriangle,
  Boxes,
  Building2,
  Camera,
  ChevronDown,
  ChevronRight,
  Download,
  FolderKanban,
  History,
  MoreHorizontal,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { toast } from "sonner";

import { useAdmin } from "@/components/auth/AuthProvider";
import { DeletableLightbox } from "@/components/domain/DeletableLightbox";
import { TextInput } from "@/components/domain/FormBits";
import { InventoryEntryDialog } from "@/components/domain/InventoryEntryDialog";
import { PageHeader } from "@/components/domain/PageHeader";
import { EmptyState, Panel } from "@/components/domain/Panel";
import { PersonAvatar } from "@/components/domain/PersonAvatar";
import {
  ActorRoleBadge,
  AddSiteToProjectDialog,
  InventoryProgressBar,
  InventoryUsageDialog,
  ProjectStockDialog,
  SiteAllocationDialog,
  StockAlertBadge,
  SupervisorUpdateBadge,
} from "@/components/domain/ProjectInventoryDialogs";
import { SegmentedControl } from "@/components/domain/SegmentedControl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { describeChanges, describeFields } from "@/lib/auditLog";
import { firebase } from "@/lib/firebase";
import { formatDateTime, formatDay, plural } from "@/lib/format";
import { formatPack, formatQuantity, isUsedUp, itemKey, remaining, toCsv, totalsByItem } from "@/lib/inventory";
import { defaultSiteAmong } from "@/lib/prefs";
import {
  availableAtSite,
  availableToAllocate,
  getStockAlert,
  isSupervisorHighlighted,
  siteConsumptionPercent,
} from "@/lib/projectInventory";
import { attempt, logAction, useLiveStore, useLookups, useNow } from "@/lib/store";
import { DAY, dayStart } from "@/lib/time";
import { cn } from "@/lib/utils";
import type {
  InventoryChanges,
  InventoryEntry,
  ProjectInventoryItem,
  SiteInventoryAllocation,
  SitePhoto,
} from "@/types/domain";

type TabMode = "byProject" | "bySite" | "usage" | "legacy";
type QuickFilter = "all" | "updated" | "alerts";
type Range = "today" | "7d" | "30d" | "all";

const RANGES: { value: Range; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "all", label: "All" },
];

function rangeStart(range: Range, now: number): number {
  const today = dayStart(now);
  if (range === "today") return today;
  if (range === "7d") return today - 6 * DAY;
  if (range === "30d") return today - 29 * DAY;
  return 0;
}

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Full inventory hub: project stock, site allocations, consumption logs,
 * supervisor update highlights, admin/superadmin editing, and legacy deliveries.
 */
export function InventoryView() {
  const admin = useAdmin();
  const {
    projects,
    sites,
    photos,
    inventory,
    projectInventory,
    siteInventory,
    inventoryUsage,
    addInventoryEntry,
    updateInventoryEntry,
    deleteInventoryEntry,
    deleteProjectStock,
    deleteSiteAllocation,
  } = useLiveStore();
  const { siteById, personById } = useLookups();
  const now = useNow();

  const [tab, setTab] = useState<TabMode>("byProject");
  const [projectId, setProjectId] = useState<string>("all");
  const [site, setSite] = useState<string>(() => defaultSiteAmong(sites));
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [range, setRange] = useState<Range>("all");
  const [query, setQuery] = useState("");

  // Project & Site Allocation dialogs
  const [stockDialog, setStockDialog] = useState<{
    open: boolean;
    item?: ProjectInventoryItem | null;
    projectId?: string;
  }>({
    open: false,
    item: null,
  });
  const [allocDialog, setAllocDialog] = useState<{
    open: boolean;
    allocation?: SiteInventoryAllocation | null;
    projectItemId?: string;
    projectId?: string;
    siteId?: string;
  }>({ open: false, allocation: null });
  const [addSiteDialog, setAddSiteDialog] = useState<{ open: boolean; projectId?: string }>({ open: false });
  const [usageDialog, setUsageDialog] = useState<{ open: boolean; allocationId?: string }>({ open: false });
  const [deletingStock, setDeletingStock] = useState<ProjectInventoryItem | null>(null);
  const [deletingAlloc, setDeletingAlloc] = useState<SiteInventoryAllocation | null>(null);

  // Legacy inventory dialogs
  const [editingLegacy, setEditingLegacy] = useState<InventoryEntry | null | undefined>(undefined);
  const [deletingLegacy, setDeletingLegacy] = useState<InventoryEntry | null>(null);
  const [busy, setBusy] = useState(false);

  const [proof, setProof] = useState<{ photos: SitePhoto[]; openId: string } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(new Set());
  const [expandedUnallocated, setExpandedUnallocated] = useState<Set<string>>(new Set());
  const toggleExpanded = (id: string) =>
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleProject = (id: string) =>
    setExpandedProjects(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleUnallocated = (id: string) =>
    setExpandedUnallocated(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const projectById = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);
  const photoById = useMemo(() => new Map(photos.map(p => [p.id, p])), [photos]);
  const proofByEntry = useMemo(() => {
    const map = new Map<string, SitePhoto[]>();
    for (const photo of photos) {
      if (photo.inventoryId) map.set(photo.inventoryId, [...(map.get(photo.inventoryId) ?? []), photo]);
    }
    return map;
  }, [photos]);

  const sitesInScope = useMemo(
    () => (projectId === "all" ? sites : sites.filter(s => s.projectId === projectId)),
    [sites, projectId]
  );

  const projectName = (id: string) => projectById.get(id)?.name ?? "Unknown project";
  const siteName = (id: string) => siteById.get(id)?.name ?? "Unknown site";

  // Summary counts (global across store so KPI cards always stay informative)
  const kpis = useMemo(() => {
    const allocAlerts = siteInventory.filter(
      a => getStockAlert(a.quantity, availableAtSite(a)).level !== "ok"
    ).length;
    const stockAlerts = projectInventory.filter(
      p => getStockAlert(p.quantity, availableToAllocate(p)).level !== "ok"
    ).length;
    const supervisorUpdates =
      siteInventory.filter(isSupervisorHighlighted).length +
      projectInventory.filter(isSupervisorHighlighted).length +
      inventory.filter(isSupervisorHighlighted).length;
    return {
      stockCount: projectInventory.length,
      allocCount: siteInventory.length,
      alertCount: allocAlerts + stockAlerts,
      supervisorUpdates,
      usageCount: inventoryUsage.length,
    };
  }, [projectInventory, siteInventory, inventory, inventoryUsage]);

  const from = rangeStart(range, now);
  const q = query.trim().toLowerCase();

  const filteredAllocations = useMemo(() => {
    return siteInventory
      .filter(a => {
        if (projectId !== "all" && a.projectId !== projectId) return false;
        if (site !== "all" && a.siteId !== site) return false;
        if (a.allocatedAt < from) return false;
        if (quickFilter === "updated" && !isSupervisorHighlighted(a)) return false;
        if (quickFilter === "alerts" && getStockAlert(a.quantity, availableAtSite(a)).level === "ok") return false;
        if (
          q &&
          ![
            a.name,
            a.unit,
            siteName(a.siteId),
            projectName(a.projectId),
            a.supervisorNote ?? "",
            a.supervisorUpdatedBy ?? "",
          ].some(text => text.toLowerCase().includes(q))
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          Number(isSupervisorHighlighted(b)) - Number(isSupervisorHighlighted(a)) ||
          b.allocatedAt - a.allocatedAt
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- siteById/projectById are memoized lookups
  }, [siteInventory, projectId, site, from, quickFilter, q, siteById, projectById]);

  const filteredProjectStock = useMemo(() => {
    return projectInventory
      .filter(item => {
        if (projectId !== "all" && item.projectId !== projectId) return false;
        if (item.receivedAt < from) return false;
        if (quickFilter === "updated" && !isSupervisorHighlighted(item)) return false;
        if (
          quickFilter === "alerts" &&
          getStockAlert(item.quantity, availableToAllocate(item)).level === "ok"
        ) {
          return false;
        }
        if (
          q &&
          ![item.name, item.unit, item.note ?? "", projectName(item.projectId)].some(text =>
            text.toLowerCase().includes(q)
          )
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          Number(isSupervisorHighlighted(b)) - Number(isSupervisorHighlighted(a)) ||
          b.receivedAt - a.receivedAt
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- projectById is memoized
  }, [projectInventory, projectId, from, quickFilter, q, projectById]);

  const filteredUsage = useMemo(() => {
    return inventoryUsage.filter(u => {
      if (projectId !== "all" && u.projectId !== projectId) return false;
      if (site !== "all" && u.siteId !== site) return false;
      if (u.at < from) return false;
      if (quickFilter === "updated" && u.actorRole === "admin") return false;
      if (
        q &&
        ![u.name, u.actorName, u.note ?? "", siteName(u.siteId), projectName(u.projectId)].some(text =>
          text.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lookup maps
  }, [inventoryUsage, projectId, site, from, quickFilter, q, siteById, projectById]);

  const filteredLegacy = useMemo(() => {
    return inventory.filter(e => {
      const sObj = siteById.get(e.siteId);
      if (projectId !== "all" && sObj?.projectId !== projectId) return false;
      if (site !== "all" && e.siteId !== site) return false;
      if (e.receivedAt < from) return false;
      if (quickFilter === "updated" && !isSupervisorHighlighted(e)) return false;
      if (quickFilter === "alerts" && getStockAlert(e.quantity, remaining(e)).level === "ok") return false;
      if (q && ![e.name, e.personName, e.note ?? "", e.unit].some(text => text.toLowerCase().includes(q))) {
        return false;
      }
      return true;
    });
  }, [inventory, projectId, site, from, quickFilter, q, siteById]);

  const projectGroups = useMemo(() => {
    const scopedProjects = projectId === "all" ? projects : projects.filter(p => p.id === projectId);
    const hasFilter = site !== "all" || quickFilter !== "all" || range !== "all" || Boolean(q);
    return scopedProjects
      .map(project => {
        const stockItems = filteredProjectStock.filter(i => i.projectId === project.id);
        const unallocatedItems = stockItems.filter(i => availableToAllocate(i) > 0);
        const fullyAllocatedItems = stockItems.filter(i => availableToAllocate(i) <= 0);
        const projectAllocs = filteredAllocations.filter(a => a.projectId === project.id);

        const bySiteMap = new Map<string, SiteInventoryAllocation[]>();
        for (const alloc of projectAllocs) {
          bySiteMap.set(alloc.siteId, [...(bySiteMap.get(alloc.siteId) ?? []), alloc]);
        }
        const allocatedSites = [...bySiteMap.entries()]
          .map(([sId, allocs]) => ({
            siteId: sId,
            site: siteById.get(sId),
            allocations: allocs,
            consumptionPercent: siteConsumptionPercent(allocs),
            highlighted: allocs.some(isSupervisorHighlighted),
          }))
          .sort(
            (a, b) =>
              Number(b.highlighted) - Number(a.highlighted) ||
              b.consumptionPercent - a.consumptionPercent ||
              siteName(a.siteId).localeCompare(siteName(b.siteId))
          );

        const highlighted =
          stockItems.some(isSupervisorHighlighted) || projectAllocs.some(isSupervisorHighlighted);
        const matchesProjectQuery = q ? project.name.toLowerCase().includes(q) : false;

        return {
          project,
          stockItems,
          unallocatedItems,
          fullyAllocatedItems,
          allocatedSites,
          allocationsCount: projectAllocs.length,
          projectSitesCount: sites.filter(s => s.projectId === project.id).length,
          highlighted,
          matchesProjectQuery,
        };
      })
      .filter(group => {
        if (!hasFilter) return true;
        if (site !== "all" || quickFilter !== "all" || range !== "all") {
          return group.allocatedSites.length > 0 || group.stockItems.length > 0;
        }
        return group.allocatedSites.length > 0 || group.stockItems.length > 0 || group.matchesProjectQuery;
      })
      .sort(
        (a, b) =>
          Number(b.highlighted) - Number(a.highlighted) ||
          b.allocatedSites.length - a.allocatedSites.length ||
          b.stockItems.length - a.stockItems.length ||
          a.project.name.localeCompare(b.project.name)
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lookup helpers are memoized
  }, [projects, sites, projectId, site, quickFilter, range, q, filteredProjectStock, filteredAllocations, siteById]);

  const siteGroups = useMemo(() => {
    const bySiteMap = new Map<string, SiteInventoryAllocation[]>();
    for (const alloc of filteredAllocations) {
      bySiteMap.set(alloc.siteId, [...(bySiteMap.get(alloc.siteId) ?? []), alloc]);
    }
    if (site !== "all" && !bySiteMap.has(site) && quickFilter === "all" && !q) {
      const selected = siteById.get(site);
      if (selected && (projectId === "all" || selected.projectId === projectId)) {
        bySiteMap.set(site, []);
      }
    }
    return [...bySiteMap.entries()]
      .map(([sId, allocs]) => {
        const sObj = siteById.get(sId);
        const pId = sObj?.projectId ?? allocs[0]?.projectId ?? "";
        const hasProjectUnallocated = pId
          ? projectInventory.some(i => i.projectId === pId && availableToAllocate(i) > 0)
          : false;
        return {
          siteId: sId,
          site: sObj,
          projectId: pId,
          allocations: allocs,
          consumptionPercent: siteConsumptionPercent(allocs),
          highlighted: allocs.some(isSupervisorHighlighted),
          hasProjectUnallocated,
        };
      })
      .sort(
        (a, b) =>
          Number(b.highlighted) - Number(a.highlighted) ||
          b.consumptionPercent - a.consumptionPercent ||
          siteName(a.siteId).localeCompare(siteName(b.siteId))
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lookup helpers are memoized
  }, [filteredAllocations, site, projectId, quickFilter, q, siteById, projectInventory]);

  const legacyTotals = useMemo(() => totalsByItem(filteredLegacy), [filteredLegacy]);
  const loggedBy = (e: InventoryEntry) => e.personName || personById.get(e.personId)?.name || "—";
  const proofOf = (e: InventoryEntry) => proofByEntry.get(e.id) ?? [];
  const hasDetails = (e: InventoryEntry) => e.usage.length > 0 || proofOf(e).length > 0;
  const detailsLabel = (e: InventoryEntry) =>
    [e.usage.length && `Used ${plural(e.usage.length, "time")}`, proofOf(e).length && plural(proofOf(e).length, "photo")]
      .filter(Boolean)
      .join(" · ");

  const exportCsv = () => {
    const dateStamp = new Date(now).toISOString().slice(0, 10);
    if (tab === "bySite") {
      const rows = filteredAllocations.map(a => [
        projectName(a.projectId),
        siteName(a.siteId),
        a.name,
        formatQuantity(a.quantity),
        formatQuantity(a.usedQuantity),
        formatQuantity(availableAtSite(a)),
        a.unit,
        formatDateTime(a.allocatedAt),
        isSupervisorHighlighted(a) ? `Inventory updated (${a.supervisorUpdatedBy ?? "Team member"})` : "",
      ]);
      logAction("Exported site allocations CSV", { kind: "export", changes: describeFields([{ label: "rows", value: rows.length }]) });
      download(
        `site-allocations-${dateStamp}.csv`,
        toCsv(["Project", "Site", "Item", "Allocated", "Used", "Left", "Unit", "Allocated At", "Status"], rows)
      );
      return;
    }
    if (tab === "byProject") {
      const rows = filteredProjectStock.map(p => [
        projectName(p.projectId),
        p.name,
        formatQuantity(p.quantity),
        formatQuantity(p.allocatedQuantity),
        formatQuantity(availableToAllocate(p)),
        formatQuantity(p.usedQuantity),
        p.unit,
        p.note ?? "",
      ]);
      logAction("Exported project stock CSV", { kind: "export", changes: describeFields([{ label: "rows", value: rows.length }]) });
      download(
        `project-stock-${dateStamp}.csv`,
        toCsv(["Project", "Item", "Total", "Allocated", "Unallocated", "Used", "Unit", "Note"], rows)
      );
      return;
    }
    if (tab === "usage") {
      const rows = filteredUsage.map(u => [
        formatDateTime(u.at),
        projectName(u.projectId),
        siteName(u.siteId),
        u.name,
        formatQuantity(u.quantity),
        u.unit,
        u.actorName,
        u.actorRole,
        u.note ?? "",
      ]);
      logAction("Exported inventory usage CSV", { kind: "export", changes: describeFields([{ label: "rows", value: rows.length }]) });
      download(
        `inventory-usage-${dateStamp}.csv`,
        toCsv(["Time", "Project", "Site", "Item", "Used", "Unit", "Actor", "Role", "Note"], rows)
      );
      return;
    }
    const rows = filteredLegacy.map(e => [
      formatDateTime(e.receivedAt),
      siteName(e.siteId),
      e.name,
      formatQuantity(e.quantity),
      e.unit,
      formatQuantity(e.usedQuantity),
      formatQuantity(remaining(e)),
      e.personName,
      e.note ?? "",
      e.editedAt ? `Corrected ${formatDateTime(e.editedAt)}` : "",
    ]);
    logAction("Exported inventory CSV", { kind: "export", changes: describeFields([{ label: "rows", value: rows.length }]) });
    download(
      `inventory-deliveries-${dateStamp}.csv`,
      toCsv(["Received", "Site", "Item", "Quantity", "Unit", "Used", "Left", "Logged by", "Note", "Edited"], rows)
    );
  };

  const saveLegacy = async (changes: InventoryChanges, reason: string) => {
    const target = editingLegacy;
    const myName = personById.get(firebase().auth.currentUser?.uid ?? "")?.name ?? "Admin";
    const label = target
      ? `Corrected inventory "${target.name}" at ${siteName(target.siteId)}`
      : `Added inventory "${changes.name}" ${formatQuantity(changes.quantity)} ${changes.unit} at ${siteName(changes.siteId)}`;
    const outcome = await attempt(
      label,
      () => (target ? updateInventoryEntry(target.id, changes) : addInventoryEntry(changes, myName)),
      {
        targetType: "inventory",
        targetId: target?.id,
        note: reason,
        changes: target
          ? describeChanges([
              { label: "item", before: target.name, after: changes.name.trim() },
              { label: "quantity", before: target.quantity, after: changes.quantity },
              { label: "unit", before: target.unit, after: changes.unit.trim() },
              { label: "used", before: target.usedQuantity, after: changes.usedQuantity ?? target.usedQuantity },
              { label: "site", before: siteName(target.siteId), after: siteName(changes.siteId) },
              { label: "note", before: target.note, after: changes.note?.trim() },
            ])
          : describeFields([
              { label: "item", value: changes.name.trim() },
              { label: "quantity", value: `${changes.quantity} ${changes.unit.trim()}` },
              { label: "site", value: siteName(changes.siteId) },
            ]),
      }
    );
    if (outcome) toast.success(target ? "Entry corrected" : "Item added");
    return outcome != null;
  };

  const confirmDeleteLegacy = async () => {
    if (!deletingLegacy) return;
    setBusy(true);
    const outcome = await attempt(
      `Deleted inventory "${deletingLegacy.name}" at ${siteName(deletingLegacy.siteId)}`,
      () => deleteInventoryEntry(deletingLegacy.id),
      { targetType: "inventory", targetId: deletingLegacy.id }
    );
    setBusy(false);
    if (outcome) toast.success("Entry deleted");
    setDeletingLegacy(null);
  };

  const confirmDeleteStock = async () => {
    if (!deletingStock) return;
    setBusy(true);
    const outcome = await attempt(
      `Deleted project stock "${deletingStock.name}"`,
      () => deleteProjectStock(deletingStock.id),
      { targetType: "inventory", targetId: deletingStock.id }
    );
    setBusy(false);
    if (outcome) toast.success("Project stock deleted");
    setDeletingStock(null);
  };

  const confirmDeleteAlloc = async () => {
    if (!deletingAlloc) return;
    setBusy(true);
    const outcome = await attempt(
      `Deleted site allocation "${deletingAlloc.name}" at ${siteName(deletingAlloc.siteId)}`,
      () => deleteSiteAllocation(deletingAlloc.id),
      { targetType: "inventory", targetId: deletingAlloc.id }
    );
    setBusy(false);
    if (outcome) toast.success("Site allocation removed");
    setDeletingAlloc(null);
  };

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Project stock pools, site-level allocations, usage entries, and inventory updates across all jobs."
        actions={
          <>
            <Button
              variant="outline"
              size="lg"
              className="rounded-xl bg-card"
              onClick={() => setStockDialog({ open: true, item: null })}
              disabled={projects.length === 0}
            >
              <PackagePlus /> Add stock
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="rounded-xl bg-card"
              onClick={() =>
                setAddSiteDialog({ open: true, projectId: projectId === "all" ? undefined : projectId })
              }
              disabled={projects.length === 0}
            >
              <Building2 /> Add site to project
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="rounded-xl bg-card"
              onClick={() => setAllocDialog({ open: true, allocation: null })}
              disabled={projectInventory.length === 0}
            >
              <Boxes /> Allocate to site
            </Button>
            <Button
              size="lg"
              className="rounded-xl px-4 shadow-glow"
              onClick={() => setUsageDialog({ open: true })}
              disabled={siteInventory.length === 0}
            >
              <Plus /> Record usage
            </Button>
            <Button variant="outline" size="lg" className="rounded-xl bg-card" onClick={exportCsv}>
              <Download /> Export
            </Button>
          </>
        }
      />

      {/* KPI summary cards */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => {
            setTab("byProject");
            setQuickFilter("all");
          }}
          className="surface rounded-2xl p-4 text-left transition-shadow hover:shadow-lift"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Package className="size-4 text-primary" /> Project stock
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight">{kpis.stockCount}</div>
          <div className="text-xs text-muted-foreground">items across {projects.length} projects</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTab("bySite");
            setQuickFilter("all");
          }}
          className="surface rounded-2xl p-4 text-left transition-shadow hover:shadow-lift"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Boxes className="size-4 text-primary" /> Site allocations
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight">{kpis.allocCount}</div>
          <div className="text-xs text-muted-foreground">active site stock lines</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setQuickFilter(prev => (prev === "alerts" ? "all" : "alerts"));
            if (tab === "usage") setTab("bySite");
          }}
          className={cn(
            "surface rounded-2xl p-4 text-left transition-shadow hover:shadow-lift",
            quickFilter === "alerts" && "ring-2 ring-danger/50"
          )}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <AlertTriangle className="size-4 text-danger" /> Low / depleted
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight">{kpis.alertCount}</div>
          <div className="text-xs text-muted-foreground">click to filter alerts</div>
        </button>

        <button
          type="button"
          onClick={() => setQuickFilter(prev => (prev === "updated" ? "all" : "updated"))}
          className={cn(
            "surface rounded-2xl p-4 text-left transition-shadow hover:shadow-lift",
            kpis.supervisorUpdates > 0 && "field-updated border-field-update/40",
            quickFilter === "updated" && "ring-2 ring-field-update"
          )}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-field-update">
            <Sparkles className="size-4 text-field-update" /> On-site updates
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight">{kpis.supervisorUpdates}</div>
          <div className="text-xs text-field-update/80">
            {kpis.supervisorUpdates > 0 ? "highlighted in violet" : "no highlighted updates"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTab("usage");
            setQuickFilter("all");
          }}
          className="surface col-span-2 rounded-2xl p-4 text-left transition-shadow hover:shadow-lift sm:col-span-1"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <History className="size-4 text-primary" /> Usage entries
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight">{kpis.usageCount}</div>
          <div className="text-xs text-muted-foreground">recorded consumptions</div>
        </button>
      </div>

      {/* Filters */}
      <div className="surface mb-5 space-y-3 rounded-2xl p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { value: "byProject", label: "By project", count: projectGroups.length },
              { value: "bySite", label: "By site", count: siteGroups.length },
              { value: "usage", label: "Usage history", count: filteredUsage.length },
              { value: "legacy", label: "Legacy deliveries", count: filteredLegacy.length },
            ]}
          />

          <SegmentedControl
            size="sm"
            value={quickFilter}
            onChange={setQuickFilter}
            options={[
              { value: "all", label: "All" },
              { value: "updated", label: "Inventory updated", count: kpis.supervisorUpdates },
              { value: "alerts", label: "Low / Depleted", count: kpis.alertCount },
            ]}
          />
        </div>

        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              placeholder="Search item, project, site, supervisor or note…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="h-10 pl-10"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="lg" className="h-10 rounded-xl bg-card" />}>
                <FolderKanban /> {projectId === "all" ? "All projects" : projectName(projectId)}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuRadioGroup
                  value={projectId}
                  onValueChange={v => {
                    const nextProj = String(v);
                    setProjectId(nextProj);
                    if (nextProj !== "all" && site !== "all") {
                      const sObj = siteById.get(site);
                      if (sObj?.projectId !== nextProj) setSite("all");
                    }
                  }}
                >
                  <DropdownMenuRadioItem value="all">All projects</DropdownMenuRadioItem>
                  {projects.map(p => (
                    <DropdownMenuRadioItem key={p.id} value={p.id}>
                      <span className="size-2 rounded-full" style={{ backgroundColor: p.color }} /> {p.name}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="lg" className="h-10 rounded-xl bg-card" />}>
                <Building2 /> {site === "all" ? "All sites" : siteName(site)}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuRadioGroup value={site} onValueChange={v => setSite(String(v))}>
                  <DropdownMenuRadioItem value="all">All sites</DropdownMenuRadioItem>
                  {sitesInScope.map(s => (
                    <DropdownMenuRadioItem key={s.id} value={s.id}>
                      <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} /> <EntityName kind="site">{s.name}</EntityName>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <SegmentedControl size="sm" options={RANGES} value={range} onChange={setRange} />
          </div>
        </div>
      </div>

      {/* TAB 1: PROJECT-WISE STOCK & ALLOCATED SITES */}
      {tab === "byProject" && (
        projectGroups.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="size-6" />}
            title="No project inventory matches"
            description="Create a project or add stock to a project, or clear your active filters."
            action={
              projects.length > 0 ? (
                <Button onClick={() => setStockDialog({ open: true, item: null })}>
                  <PackagePlus /> Add project stock
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-4">
            {projectGroups.map(group => {
              const isOpen = expandedProjects.has(group.project.id);
              const isUnallocatedOpen = expandedUnallocated.has(group.project.id);
              const totalProjectAllocs = siteInventory.filter(a => a.projectId === group.project.id).length;

              return (
                <div
                  key={group.project.id}
                  className={cn(
                    "surface overflow-hidden rounded-2xl transition-shadow",
                    group.highlighted && "border-field-update/50"
                  )}
                >
                  {/* Clickable project header row */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleProject(group.project.id)}
                    onKeyDown={e => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleProject(group.project.id);
                      }
                    }}
                    className={cn(
                      "flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4 transition-colors hover:bg-muted/35 sm:px-5",
                      group.highlighted && "bg-field-update-soft"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {isOpen ? (
                        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <span
                        className="size-3 shrink-0 rounded-full"
                        style={{ backgroundColor: group.project.color }}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold tracking-tight"><EntityName kind="project">{group.project.name}</EntityName></span>
                          {group.highlighted && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-field-update/40 bg-field-update-soft px-2 py-0.5 text-[11px] font-semibold text-field-update">
                              <Sparkles className="size-3" /> Inventory updated
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {plural(group.allocatedSites.length, "allocated site")} ·{" "}
                          {plural(group.unallocatedItems.length, "unallocated item")} ·{" "}
                          {plural(group.stockItems.length, "total stock item")}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2" onClick={e => e.stopPropagation()}>
                      <Link
                        href={`/projects/${group.project.id}`}
                        className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-accent"
                      >
                        Project details
                      </Link>
                      <Button
                        variant="outline"
                        size="sm"
                        className="rounded-lg bg-card"
                        onClick={() =>
                          setStockDialog({ open: true, item: null, projectId: group.project.id })
                        }
                      >
                        <PackagePlus /> Add stock
                      </Button>
                    </div>
                  </div>

                  {/* Expanded project content: allocated sites + remaining unallocated stock */}
                  {isOpen && (
                    <div className="space-y-5 border-t border-border bg-muted/15 p-4 sm:px-5">
                      {/* 1. Allocated sites with consumption bars */}
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                            Allocated sites ({group.allocatedSites.length})
                          </h3>
                          {totalProjectAllocs > 0 && (
                            <span className="text-xs text-muted-foreground">
                              Click any site name to open its full details
                            </span>
                          )}
                        </div>

                        {group.allocatedSites.length === 0 ? (
                          <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
                            No stock has been allocated to sites in this project yet.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {group.allocatedSites.map(sg => (
                              <div
                                key={sg.siteId}
                                className={cn(
                                  "rounded-xl border border-border bg-card p-3.5 sm:p-4",
                                  sg.highlighted && "border-field-update/50"
                                )}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <span
                                      className="size-2.5 shrink-0 rounded-full"
                                      style={{ backgroundColor: sg.site?.color ?? group.project.color }}
                                    />
                                    <div className="min-w-0">
                                      <Link
                                        href={`/sites/${sg.siteId}`}
                                        className="font-semibold hover:text-primary"
                                      >
                                        <EntityName kind="site">{siteName(sg.siteId)}</EntityName>
                                      </Link>
                                      <span className="ml-2 text-xs text-muted-foreground">
                                        {plural(sg.allocations.length, "item")}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-3">
                                    <div className="w-40 sm:w-52">
                                      <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                                        <span className="text-muted-foreground">Site consumption</span>
                                        <span
                                          className={cn(
                                            "tabular-nums",
                                            sg.consumptionPercent >= 90
                                              ? "text-danger"
                                              : sg.consumptionPercent >= 70
                                                ? "text-warning-foreground"
                                                : "text-foreground"
                                          )}
                                        >
                                          {sg.consumptionPercent}%
                                        </span>
                                      </div>
                                      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                                        <div
                                          className={cn(
                                            "h-full rounded-full transition-all",
                                            sg.consumptionPercent >= 90
                                              ? "bg-danger"
                                              : sg.consumptionPercent >= 70
                                                ? "bg-warning"
                                                : "bg-primary"
                                          )}
                                          style={{ width: `${Math.min(100, sg.consumptionPercent)}%` }}
                                        />
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                <ul className="mt-3 divide-y border-t border-border/70">
                                  {sg.allocations.map(alloc => {
                                    const left = availableAtSite(alloc);
                                    const highlighted = isSupervisorHighlighted(alloc);
                                    return (
                                      <li
                                        key={alloc.id}
                                        className={cn(
                                          "space-y-2 py-3 last:pb-0",
                                          highlighted && "field-updated -mx-2 rounded-lg px-2"
                                        )}
                                      >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                          <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                              <span className="font-semibold">{alloc.name}</span>
                                              <StockAlertBadge total={alloc.quantity} available={left} outLabel="Depleted" />
                                              {alloc.editedAt && !highlighted && (
                                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                                  Edited {formatDay(alloc.editedAt)}
                                                </span>
                                              )}
                                            </div>
                                            <div className="text-xs text-muted-foreground">
                                              Allocated {formatDateTime(alloc.allocatedAt)}
                                              {alloc.supervisorNote ? ` · ${alloc.supervisorNote}` : ""}
                                            </div>
                                          </div>
                                          <div className="flex items-center gap-1">
                                            <div className="mr-1.5 text-right text-xs">
                                              <div
                                                className={cn(
                                                  "font-semibold tabular-nums",
                                                  left < 0 ? "text-danger" : "text-foreground"
                                                )}
                                              >
                                                {left < 0
                                                  ? `${formatQuantity(left)} ${alloc.unit}`
                                                  : `${formatQuantity(left)} ${alloc.unit} left`}
                                              </div>
                                              <div className="text-muted-foreground">
                                                of {formatQuantity(alloc.quantity)} ({formatQuantity(alloc.usedQuantity)} used)
                                              </div>
                                            </div>
                                            <Button
                                              variant="ghost"
                                              size="icon-sm"
                                              className="rounded-lg"
                                              title="Record usage"
                                              onClick={() => setUsageDialog({ open: true, allocationId: alloc.id })}
                                            >
                                              <Plus className="size-4" />
                                            </Button>
                                            <Button
                                              variant="ghost"
                                              size="icon-sm"
                                              className="rounded-lg"
                                              title="Edit allocation"
                                              onClick={() => setAllocDialog({ open: true, allocation: alloc })}
                                            >
                                              <Pencil className="size-4" />
                                            </Button>
                                            <Button
                                              variant="ghost"
                                              size="icon-sm"
                                              className="rounded-lg text-muted-foreground hover:text-danger"
                                              title="Remove allocation"
                                              onClick={() => setDeletingAlloc(alloc)}
                                            >
                                              <Trash2 className="size-4" />
                                            </Button>
                                          </div>
                                        </div>
                                        <InventoryProgressBar total={alloc.quantity} used={alloc.usedQuantity} />
                                        <SupervisorUpdateBadge
                                          item={alloc}
                                          collectionName="siteInventory"
                                          id={alloc.id}
                                          compact
                                        />
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* 2. Remaining unallocated project inventory: count first, expandable items + Allocate button at the side */}
                      <div className="rounded-xl border border-dashed border-border bg-card p-3.5 sm:p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => toggleUnallocated(group.project.id)}
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                          >
                            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent text-sm font-bold text-primary tabular-nums">
                              {group.unallocatedItems.length}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 font-semibold">
                                <span>
                                  Remaining unallocated{" "}
                                  {group.unallocatedItems.length === 1 ? "item" : "items"}
                                </span>
                                {isUnallocatedOpen ? (
                                  <ChevronDown className="size-4 text-muted-foreground" />
                                ) : (
                                  <ChevronRight className="size-4 text-muted-foreground" />
                                )}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {group.unallocatedItems.length > 0
                                  ? isUnallocatedOpen
                                    ? "Click to collapse unallocated inventory items"
                                    : "Click to view remaining unallocated project inventory"
                                  : group.fullyAllocatedItems.length > 0
                                    ? `All ${group.fullyAllocatedItems.length} stock items are currently allocated`
                                    : "Add stock to this project to begin allocating"}
                              </div>
                            </div>
                          </button>

                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="rounded-lg bg-card"
                              onClick={() => setAddSiteDialog({ open: true, projectId: group.project.id })}
                            >
                              <Building2 /> Add site
                            </Button>
                            <Button
                              size="sm"
                              className="rounded-lg"
                              disabled={group.unallocatedItems.length === 0 || group.projectSitesCount === 0}
                              onClick={() =>
                                setAllocDialog({
                                  open: true,
                                  allocation: null,
                                  projectId: group.project.id,
                                })
                              }
                              title={
                                group.projectSitesCount === 0
                                  ? "Add a site to this project first"
                                  : group.unallocatedItems.length === 0
                                    ? "No remaining unallocated stock"
                                    : "Allocate project stock to a site"
                              }
                            >
                              <Boxes /> Allocate
                            </Button>
                          </div>
                        </div>

                        {isUnallocatedOpen && (
                          <div className="mt-3 space-y-2 border-t border-border pt-3">
                            {group.unallocatedItems.length === 0 ? (
                              <p className="text-xs text-muted-foreground">
                                No remaining unallocated items in <EntityName kind="project">{group.project.name}</EntityName>.
                              </p>
                            ) : (
                              group.unallocatedItems.map(item => {
                                const free = availableToAllocate(item);
                                const highlighted = isSupervisorHighlighted(item);
                                return (
                                  <div
                                    key={item.id}
                                    className={cn(
                                      "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3",
                                      highlighted && "field-updated border-field-update/40"
                                    )}
                                  >
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold">{item.name}</span>
                                        <StockAlertBadge total={item.quantity} available={free} outLabel="Depleted" />
                                        <span className="text-xs font-semibold tabular-nums text-primary">
                                          {formatQuantity(free)} {item.unit} unallocated
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                          of {formatQuantity(item.quantity)} total ({formatQuantity(item.allocatedQuantity)} allocated)
                                        </span>
                                      </div>
                                      {item.note && (
                                        <p className="text-xs text-muted-foreground">{item.note}</p>
                                      )}
                                      <InventoryProgressBar
                                        total={item.quantity}
                                        used={item.usedQuantity}
                                        allocated={item.allocatedQuantity}
                                      />
                                      <SupervisorUpdateBadge
                                        item={item}
                                        collectionName="projectInventory"
                                        id={item.id}
                                        compact
                                      />
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="rounded-lg"
                                        disabled={group.projectSitesCount === 0}
                                        onClick={() =>
                                          setAllocDialog({
                                            open: true,
                                            allocation: null,
                                            projectItemId: item.id,
                                            projectId: group.project.id,
                                          })
                                        }
                                      >
                                        <Boxes /> Allocate
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        className="rounded-lg"
                                        title="Edit project stock"
                                        onClick={() => setStockDialog({ open: true, item })}
                                      >
                                        <Pencil className="size-4" />
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        className="rounded-lg text-muted-foreground hover:text-danger"
                                        title="Delete project stock"
                                        onClick={() => setDeletingStock(item)}
                                      >
                                        <Trash2 className="size-4" />
                                      </Button>
                                    </div>
                                  </div>
                                );
                              })
                            )}

                            {group.fullyAllocatedItems.length > 0 && (
                              <div className="pt-2">
                                <div className="mb-1.5 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
                                  Fully allocated stock ({group.fullyAllocatedItems.length})
                                </div>
                                <div className="grid gap-2 sm:grid-cols-2">
                                  {group.fullyAllocatedItems.map(item => (
                                    <div
                                      key={item.id}
                                      className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/30 px-3 py-2 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-semibold">{item.name}</div>
                                        <div className="text-muted-foreground">
                                          {formatQuantity(item.quantity)} {item.unit} (0 unallocated)
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-1">
                                        <Button
                                          variant="ghost"
                                          size="icon-sm"
                                          className="rounded-lg"
                                          title="Edit project stock"
                                          onClick={() => setStockDialog({ open: true, item })}
                                        >
                                          <Pencil className="size-3.5" />
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="icon-sm"
                                          className="rounded-lg text-muted-foreground hover:text-danger"
                                          title="Delete project stock"
                                          onClick={() => setDeletingStock(item)}
                                        >
                                          <Trash2 className="size-3.5" />
                                        </Button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {/* TAB 2: SITE-WISE INVENTORY & CONSUMPTION */}
      {tab === "bySite" && (
        siteGroups.length === 0 ? (
          <EmptyState
            icon={<Building2 className="size-6" />}
            title="No site allocations match"
            description="Allocate project stock to a site, or clear your filters."
            action={
              projects.length > 0 && projectInventory.length > 0 ? (
                <Button onClick={() => setAllocDialog({ open: true, allocation: null })}>
                  <Boxes /> Allocate to site
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-4">
            {siteGroups.map(sg => (
              <Panel
                key={sg.siteId}
                title={
                  <span className="flex flex-wrap items-center gap-2.5">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: sg.site?.color ?? "#64748b" }}
                    />
                    <Link href={`/sites/${sg.siteId}`} className="hover:text-primary">
                      <EntityName kind="site">{siteName(sg.siteId)}</EntityName>
                    </Link>
                    {sg.projectId && (
                      <Link
                        href={`/projects/${sg.projectId}`}
                        className="rounded-md bg-entity-project-soft px-2 py-0.5 text-xs font-semibold text-entity-project hover:underline"
                      >
                        <EntityName kind="project">{projectName(sg.projectId)}</EntityName>
                      </Link>
                    )}
                  </span>
                }
                description={`${plural(sg.allocations.length, "allocated item")} · ${sg.consumptionPercent}% consumed`}
                action={
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="w-36 sm:w-44">
                      <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                        <span className="text-muted-foreground">Consumption</span>
                        <span
                          className={cn(
                            "tabular-nums",
                            sg.consumptionPercent >= 90
                              ? "text-danger"
                              : sg.consumptionPercent >= 70
                                ? "text-warning-foreground"
                                : "text-foreground"
                          )}
                        >
                          {sg.consumptionPercent}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            sg.consumptionPercent >= 90
                              ? "bg-danger"
                              : sg.consumptionPercent >= 70
                                ? "bg-warning"
                                : "bg-primary"
                          )}
                          style={{ width: `${Math.min(100, sg.consumptionPercent)}%` }}
                        />
                      </div>
                    </div>
                    {sg.hasProjectUnallocated && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="rounded-lg"
                        onClick={() =>
                          setAllocDialog({
                            open: true,
                            allocation: null,
                            siteId: sg.siteId,
                            projectId: sg.projectId,
                          })
                        }
                      >
                        <Boxes /> Allocate
                      </Button>
                    )}
                    {sg.allocations.length > 0 && (
                      <Button
                        size="sm"
                        className="rounded-lg"
                        onClick={() =>
                          setUsageDialog({
                            open: true,
                            allocationId: sg.allocations[0]?.id,
                          })
                        }
                      >
                        <Plus /> Record usage
                      </Button>
                    )}
                  </div>
                }
                bodyClassName="p-0 sm:px-0"
              >
                {sg.allocations.length === 0 ? (
                  <p className="px-5 py-4 text-sm text-muted-foreground sm:px-6">
                    No project stock allocated to <EntityName kind="site">{siteName(sg.siteId)}</EntityName> yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto scrollbar-thin">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="pl-5 sm:pl-6">Item &amp; updates</TableHead>
                          <TableHead className="min-w-44">Stock balance</TableHead>
                          <TableHead className="text-right">Allocated</TableHead>
                          <TableHead className="text-right">Used</TableHead>
                          <TableHead className="text-right">Left</TableHead>
                          <TableHead className="w-28 pr-5 text-right sm:pr-6">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sg.allocations.map(alloc => {
                          const left = availableAtSite(alloc);
                          const highlighted = isSupervisorHighlighted(alloc);
                          return (
                            <TableRow
                              key={alloc.id}
                              className={cn(highlighted && "field-updated")}
                            >
                              <TableCell className="min-w-56 pl-5 align-top whitespace-normal sm:pl-6">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold">{alloc.name}</span>
                                  <StockAlertBadge total={alloc.quantity} available={left} outLabel="Depleted" />
                                  {alloc.editedAt && !highlighted && (
                                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                      Edited {formatDay(alloc.editedAt)}
                                    </span>
                                  )}
                                </div>
                                {alloc.supervisorNote && (
                                  <p className="mt-1 text-xs text-muted-foreground">{alloc.supervisorNote}</p>
                                )}
                                <div className="mt-1.5">
                                  <SupervisorUpdateBadge
                                    item={alloc}
                                    collectionName="siteInventory"
                                    id={alloc.id}
                                    compact
                                  />
                                </div>
                              </TableCell>
                              <TableCell className="align-top">
                                <InventoryProgressBar total={alloc.quantity} used={alloc.usedQuantity} className="mt-1.5" />
                                <div className="mt-1 text-[11px] text-muted-foreground">
                                  Allocated {formatDateTime(alloc.allocatedAt)}
                                </div>
                              </TableCell>
                              <TableCell className="text-right align-top font-semibold tabular-nums">
                                {formatQuantity(alloc.quantity)}{" "}
                                <span className="font-normal text-muted-foreground">{alloc.unit}</span>
                              </TableCell>
                              <TableCell className="text-right align-top tabular-nums">
                                {formatQuantity(alloc.usedQuantity)}
                              </TableCell>
                              <TableCell
                                className={cn(
                                  "text-right align-top font-semibold tabular-nums",
                                  left < 0 && "text-danger"
                                )}
                              >
                                {formatQuantity(left)}
                              </TableCell>
                              <TableCell className="pr-5 text-right align-top sm:pr-6">
                                <div className="inline-flex items-center gap-1">
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="rounded-lg"
                                    title="Edit allocation"
                                    onClick={() => setAllocDialog({ open: true, allocation: alloc })}
                                  >
                                    <Pencil className="size-4" />
                                  </Button>
                                  <DropdownMenu>
                                    <DropdownMenuTrigger
                                      render={<Button variant="ghost" size="icon-sm" className="rounded-lg" />}
                                    >
                                      <MoreHorizontal className="size-4" />
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-44">
                                      <DropdownMenuItem
                                        onClick={() => setUsageDialog({ open: true, allocationId: alloc.id })}
                                      >
                                        <Plus /> Record usage
                                      </DropdownMenuItem>
                                      <DropdownMenuItem onClick={() => setAllocDialog({ open: true, allocation: alloc })}>
                                        <Pencil /> Edit allocation
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        variant="destructive"
                                        onClick={() => setDeletingAlloc(alloc)}
                                      >
                                        <Trash2 /> Delete…
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </Panel>
            ))}
          </div>
        )
      )}

      {/* TAB 3: USAGE HISTORY */}
      {tab === "usage" && (
        filteredUsage.length === 0 ? (
          <EmptyState
            icon={<History className="size-6" />}
            title="No usage recorded yet"
            description="Consumption recorded by supervisors or admins at sites will appear here with actor and proof photos."
          />
        ) : (
          <Panel
            title="Consumption history"
            description={`${plural(filteredUsage.length, "usage entry", "usage entries")} across projects and sites`}
            bodyClassName="p-0 sm:px-0"
          >
            <div className="overflow-x-auto scrollbar-thin">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5 sm:pl-6">When</TableHead>
                    <TableHead>Project / Site</TableHead>
                    <TableHead>Item &amp; note</TableHead>
                    <TableHead className="text-right">Used</TableHead>
                    <TableHead>Recorded by</TableHead>
                    <TableHead className="pr-5 sm:pr-6">Proof</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsage.map(u => {
                    const proofPhotos = u.proofPhotoIds
                      .map(pid => photoById.get(pid))
                      .filter((p): p is SitePhoto => p != null);
                    const person = personById.get(u.actorId);
                    return (
                      <TableRow
                        key={u.id}
                        className={cn(u.actorRole !== "admin" && "bg-field-update-soft hover:bg-field-update/15")}
                      >
                        <TableCell className="pl-5 align-top whitespace-nowrap sm:pl-6">
                          <div className="text-sm">{formatDateTime(u.at)}</div>
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          <Link
                            href={`/projects/${u.projectId}`}
                            className="block text-xs font-semibold text-primary hover:underline"
                          >
                            <EntityName kind="project">{projectName(u.projectId)}</EntityName>
                          </Link>
                          <Link href={`/sites/${u.siteId}`} className="text-sm font-semibold hover:text-primary">
                            <EntityName kind="site">{siteName(u.siteId)}</EntityName>
                          </Link>
                        </TableCell>
                        <TableCell className="min-w-52 align-top whitespace-normal">
                          <div className="font-semibold">{u.name}</div>
                          {u.note && <p className="mt-0.5 text-xs text-muted-foreground">{u.note}</p>}
                        </TableCell>
                        <TableCell className="text-right align-top font-semibold whitespace-nowrap text-danger tabular-nums">
                          −{formatQuantity(u.quantity)} {u.unit}
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="flex items-center gap-2">
                            {person && <PersonAvatar person={person} size="xs" />}
                            <div>
                              <div className="text-sm font-semibold">{u.actorName || "Unknown"}</div>
                              <ActorRoleBadge role={u.actorRole} />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="pr-5 align-top sm:pr-6">
                          {proofPhotos.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {proofPhotos.map(ph => (
                                <button
                                  key={ph.id}
                                  type="button"
                                  onClick={() => setProof({ photos: proofPhotos, openId: ph.id })}
                                  className="relative size-10 overflow-hidden rounded-md border border-border"
                                  aria-label="Open proof photo"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnail */}
                                  <img src={ph.thumbUrl} alt="" className="size-full object-cover" />
                                  <Camera className="absolute right-0.5 bottom-0.5 size-2.5 text-white drop-shadow" />
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Panel>
        )
      )}

      {/* TAB 4: LEGACY DELIVERIES */}
      {tab === "legacy" && (
        filteredLegacy.length === 0 ? (
          <EmptyState
            icon={<Package className="size-6" />}
            title="Nothing received"
            description="No legacy delivery entries match these filters."
          />
        ) : (
          <div className="grid gap-5">
            <Panel title="Totals" description={`${plural(legacyTotals.length, "item")} · click one to filter`} bodyClassName="p-0 sm:px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5 sm:pl-6">Item</TableHead>
                    <TableHead className="text-right">Received</TableHead>
                    <TableHead className="text-right">Used</TableHead>
                    <TableHead className="text-right">Left</TableHead>
                    <TableHead className="hidden pr-5 text-right sm:table-cell sm:pr-6">Last</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {legacyTotals.map(t => (
                    <TableRow
                      key={`${itemKey(t.name)}|${t.unit}`}
                      className="cursor-pointer"
                      onClick={() => setQuery(t.name)}
                    >
                      <TableCell className="pl-5 font-semibold sm:pl-6">{t.name}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatQuantity(t.quantity)} <span className="font-normal text-muted-foreground">{t.unit}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatQuantity(t.used)}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{formatQuantity(t.left)}</TableCell>
                      <TableCell className="hidden pr-5 text-right text-muted-foreground sm:table-cell sm:pr-6">{formatDay(t.lastReceivedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Panel>

            <Panel title="Deliveries" description={plural(filteredLegacy.length, "entry", "entries")} bodyClassName="p-0 sm:px-0">
              <div className="overflow-x-auto scrollbar-thin">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5 sm:pl-6">Received</TableHead>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Qty / left</TableHead>
                      <TableHead>Logged by</TableHead>
                      <TableHead className="w-12 pr-5 sm:pr-6" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredLegacy.map(e => {
                      const open = expanded.has(e.id);
                      const highlighted = isSupervisorHighlighted(e);
                      return (
                        <Fragment key={e.id}>
                          <TableRow className={cn(open && "border-b-0", highlighted && "field-updated")}>
                            <TableCell className="pl-5 align-top whitespace-nowrap sm:pl-6">
                              <div className="text-sm">{formatDateTime(e.receivedAt)}</div>
                              <div className="text-xs text-muted-foreground"><EntityName kind="site">{siteName(e.siteId)}</EntityName></div>
                            </TableCell>
                            <TableCell className="min-w-56 align-top whitespace-normal">
                              <div className="font-semibold">{e.name}</div>
                              {e.note && <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{e.note}</div>}
                              <div className="mt-1.5">
                                <SupervisorUpdateBadge item={e} collectionName="inventory" id={e.id} compact />
                              </div>
                              {e.editedAt && !highlighted && (
                                <div className="mt-1 inline-flex rounded bg-accent px-1.5 text-[11px] font-semibold text-accent-foreground">
                                  Corrected {formatDateTime(e.editedAt)}
                                </div>
                              )}
                              {hasDetails(e) && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpanded(e.id)}
                                  aria-expanded={open}
                                  className="mt-1 flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                                >
                                  <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} /> {detailsLabel(e)}
                                </button>
                              )}
                            </TableCell>
                            <TableCell className="text-right align-top whitespace-nowrap">
                              <div className="font-semibold tabular-nums">
                                {formatQuantity(e.quantity)} <span className="font-normal text-muted-foreground">{e.unit}</span>
                                {formatPack(e) && <div className="text-xs font-normal text-muted-foreground">{formatPack(e)}</div>}
                                {isUsedUp(e) ? (
                                  <div className="mt-1 inline-flex rounded bg-success-soft px-1.5 text-[11px] font-semibold text-success">All used</div>
                                ) : (
                                  e.usedQuantity > 0 && <div className="text-xs font-normal text-muted-foreground">{formatQuantity(remaining(e))} left</div>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="align-top">
                              <div className="flex items-center gap-2">
                                {personById.get(e.personId) && <PersonAvatar person={personById.get(e.personId)!} size="xs" />}
                                <div className="min-w-0">
                                  <div className="font-semibold">{loggedBy(e)}</div>
                                  {personById.get(e.personId)?.jobTitle && (
                                    <div className="text-xs text-muted-foreground">{personById.get(e.personId)!.jobTitle}</div>
                                  )}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell className="pr-5 text-right align-top sm:pr-6">
                              <DropdownMenu>
                                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="rounded-lg" aria-label={`Actions for ${e.name}`} />}>
                                  <MoreHorizontal />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-44">
                                  <DropdownMenuItem onClick={() => setEditingLegacy(e)}>
                                    <Pencil /> Correct entry
                                  </DropdownMenuItem>
                                  <DropdownMenuItem variant="destructive" onClick={() => setDeletingLegacy(e)}>
                                    <Trash2 /> Delete…
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
                          {open && (
                            <TableRow className="bg-muted/40 hover:bg-muted/40">
                              <TableCell colSpan={5} className="pb-4 pl-5 whitespace-normal sm:pl-6">
                                <div className="space-y-2">
                                  {e.usage.length > 0 && (
                                    <ul className="space-y-0.5 border-l-2 border-border pl-2 text-xs text-muted-foreground">
                                      {e.usage.map((u, i) => (
                                        <li key={i}>
                                          <span className="font-semibold text-foreground">
                                            −{formatQuantity(u.quantity)} {e.unit}
                                          </span>{" "}
                                          · {formatDateTime(u.at)}
                                          {u.note && <> · {u.note}</>}
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                  {proofOf(e).length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {proofOf(e).map(photo => (
                                        <button
                                          key={photo.id}
                                          type="button"
                                          onClick={() => setProof({ photos: proofOf(e), openId: photo.id })}
                                          className="relative size-14 overflow-hidden rounded-md border border-border"
                                          aria-label="Open proof photo"
                                        >
                                          {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnail */}
                                          <img src={photo.thumbUrl} alt="" className="size-full object-cover" />
                                          <Camera className="absolute right-0.5 bottom-0.5 size-3 text-white drop-shadow" />
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </Panel>
          </div>
        )
      )}

      {proof && (
        <DeletableLightbox
          photos={proof.photos}
          openId={proof.openId}
          onClose={() => setProof(null)}
          onChange={id => setProof(p => (p ? { ...p, openId: id } : p))}
        />
      )}

      <ProjectStockDialog
        open={stockDialog.open}
        onOpenChange={open => setStockDialog(s => ({ ...s, open }))}
        projects={projects}
        fixedProjectId={stockDialog.projectId ?? (projectId === "all" ? undefined : projectId)}
        item={stockDialog.item}
      />

      <SiteAllocationDialog
        open={allocDialog.open}
        onOpenChange={open => setAllocDialog(s => ({ ...s, open }))}
        sites={allocDialog.projectId ? sites.filter(s => s.projectId === allocDialog.projectId) : sites}
        items={
          allocDialog.projectId
            ? projectInventory.filter(i => i.projectId === allocDialog.projectId)
            : allocDialog.siteId
              ? projectInventory.filter(i => i.projectId === siteById.get(allocDialog.siteId!)?.projectId)
              : projectInventory
        }
        fixedSiteId={allocDialog.siteId}
        fixedProjectItemId={allocDialog.projectItemId}
        allocation={allocDialog.allocation}
      />

      <AddSiteToProjectDialog
        open={addSiteDialog.open}
        onOpenChange={open => setAddSiteDialog(s => ({ ...s, open }))}
        fixedProjectId={addSiteDialog.projectId}
      />

      <InventoryUsageDialog
        open={usageDialog.open}
        onOpenChange={open => setUsageDialog(s => ({ ...s, open }))}
        allocations={siteInventory}
        photos={photos}
        sites={sites}
        actor={{ id: admin.uid, name: admin.profile.name, role: "admin" }}
        initialAllocationId={usageDialog.allocationId}
      />

      <InventoryEntryDialog
        open={editingLegacy !== undefined}
        entry={editingLegacy ?? null}
        sites={sites}
        defaultSiteId={site === "all" ? undefined : site}
        onSave={saveLegacy}
        onOpenChange={open => !open && setEditingLegacy(undefined)}
      />

      {/* Delete dialogs */}
      <Dialog open={deletingStock != null} onOpenChange={open => !open && !busy && setDeletingStock(null)}>
        <DialogContent className="rounded-xl sm:max-w-[420px]">
          <DialogTitle>Delete project stock?</DialogTitle>
          <DialogDescription>
            {deletingStock && `${deletingStock.name} (${formatQuantity(deletingStock.quantity)} ${deletingStock.unit}). `}
            Only items with 0 site allocations can be deleted.
          </DialogDescription>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => setDeletingStock(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" className="flex-1" onClick={confirmDeleteStock} disabled={busy}>
              <Trash2 /> Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={deletingAlloc != null} onOpenChange={open => !open && !busy && setDeletingAlloc(null)}>
        <DialogContent className="rounded-xl sm:max-w-[420px]">
          <DialogTitle>Remove site allocation?</DialogTitle>
          <DialogDescription>
            {deletingAlloc && `${deletingAlloc.name} (${formatQuantity(deletingAlloc.quantity)} ${deletingAlloc.unit}) at ${siteName(deletingAlloc.siteId)}. `}
            Its quantity will be returned to the parent project&apos;s unallocated pool.
          </DialogDescription>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => setDeletingAlloc(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" className="flex-1" onClick={confirmDeleteAlloc} disabled={busy}>
              <Trash2 /> Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={deletingLegacy != null} onOpenChange={open => !open && !busy && setDeletingLegacy(null)}>
        <DialogContent className="rounded-xl sm:max-w-[420px]">
          <DialogTitle>Delete this entry?</DialogTitle>
          <DialogDescription>
            {deletingLegacy && `${formatQuantity(deletingLegacy.quantity)} ${deletingLegacy.unit} ${deletingLegacy.name}. `}
            This can&apos;t be undone.
          </DialogDescription>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => setDeletingLegacy(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" className="flex-1" onClick={confirmDeleteLegacy} disabled={busy}>
              <Trash2 /> Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
