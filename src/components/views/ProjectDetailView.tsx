"use client";

import { EntityName } from "@/components/domain/EntityName";
import { ManagerName } from "@/components/domain/ManagerName";
import {
  ArrowLeft,
  Boxes,
  Building2,
  Camera,
  ChevronDown,
  History,
  Loader2,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Warehouse,
  FolderKanban,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useAdmin } from "@/components/auth/AuthProvider";
import { DeletableLightbox } from "@/components/domain/DeletableLightbox";
import { DeleteProjectDialog } from "@/components/domain/DeleteProjectDialog";
import { AssignedPeoplePanel } from "@/components/domain/AssignedPeoplePanel";
import { EmptyState, Panel } from "@/components/domain/Panel";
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
import { ProjectStockRow } from "@/components/domain/ProjectStockRow";
import { ProjectStockDistributionSheet } from "@/components/domain/ProjectStockDistributionSheet";
import { SiteStatusBadge } from "@/components/domain/SiteStatusBadge";
import { useDialogs } from "@/components/layout/DialogsProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { describeChanges } from "@/lib/auditLog";
import { formatDateTime } from "@/lib/format";
import { formatQuantity } from "@/lib/inventory";
import { availableAtSite, isSupervisorHighlighted } from "@/lib/projectInventory";
import { attempt, useLiveStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { ProjectInventoryItem, SiteInventoryAllocation, SitePhoto, SiteStatus } from "@/types/domain";

export function ProjectDetailView({ id }: { id: string }) {
  const router = useRouter();
  const admin = useAdmin();
  const { openCreateSite } = useDialogs();
  const {
    projects,
    sites,
    setSiteProject,
    setProjectStatus,
    projectInventory,
    siteInventory,
    inventoryUsage,
    photos,
    sessions,
    roster: crew,
    crew: allPeople,
    deleteProject,
    deleteProjectStock,
    deleteSiteAllocation,
  } = useLiveStore();

  const project = projects.find(value => value.id === id);
  const [stockDistributionId, setStockDistributionId] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [addSiteOpen, setAddSiteOpen] = useState(false);
  const [stockDialog, setStockDialog] = useState<{ open: boolean; item?: ProjectInventoryItem | null }>({
    open: false,
    item: null,
  });
  const [allocDialog, setAllocDialog] = useState<{
    open: boolean;
    allocation?: SiteInventoryAllocation | null;
    projectItemId?: string;
  }>({ open: false, allocation: null });
  const [usageDialog, setUsageDialog] = useState<{ open: boolean; allocationId?: string }>({ open: false });
  const [deletingStock, setDeletingStock] = useState<ProjectInventoryItem | null>(null);
  const [deletingAlloc, setDeletingAlloc] = useState<SiteInventoryAllocation | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [siteToRemove, setSiteToRemove] = useState<(typeof sites)[number] | null>(null);
  const [removingSite, setRemovingSite] = useState(false);
  const [proof, setProof] = useState<{ photos: SitePhoto[]; openId: string } | null>(null);

  const projectSites = useMemo(() => sites.filter(site => site.projectId === id), [sites, id]);
  const items = useMemo(
    () =>
      projectInventory
        .filter(item => item.projectId === id)
        .sort(
          (a, b) =>
            Number(isSupervisorHighlighted(b)) - Number(isSupervisorHighlighted(a)) ||
            b.receivedAt - a.receivedAt
        ),
    [projectInventory, id]
  );
  const allocations = useMemo(
    () =>
      siteInventory
        .filter(item => item.projectId === id)
        .sort(
          (a, b) =>
            Number(isSupervisorHighlighted(b)) - Number(isSupervisorHighlighted(a)) ||
            b.allocatedAt - a.allocatedAt
        ),
    [siteInventory, id]
  );
  const usage = useMemo(() => inventoryUsage.filter(item => item.projectId === id), [inventoryUsage, id]);
  const photoById = useMemo(() => new Map(photos.map(p => [p.id, p])), [photos]);

  const supervisorUpdatesCount =
    items.filter(isSupervisorHighlighted).length + allocations.filter(isSupervisorHighlighted).length;

  if (!project) {
    return (
      <EmptyState
        icon={<Warehouse className="size-6" />}
        title="Project not found"
        description="It may have been removed or the link is incorrect."
        action={
          <Link href="/projects">
            <Button variant="outline">Back to projects</Button>
          </Link>
        }
      />
    );
  }

  const siteName = (siteId: string) => projectSites.find(site => site.id === siteId)?.name ?? "Unknown site";

  const onConfirmDelete = async (deleteSites: boolean) => {
    setDeleting(true);
    const result = await attempt(
      deleteSites ? "Deleting project and sites" : "Deleting project",
      () => deleteProject(project.id, deleteSites),
      {
        targetType: "project",
        targetId: project.id,
        note: `${project.name} (${deleteSites ? `cascaded to ${projectSites.length} sites` : "sites detached"})`,
      }
    );
    setDeleting(false);
    if (!result) return;
    setConfirmingDelete(false);
    toast.success(`${project.name} deleted`, {
      description: deleteSites
        ? `Project and ${projectSites.length} site(s) were permanently deleted.`
        : `Project deleted. ${projectSites.length} site(s) are now independent.`,
    });
    router.push("/projects");
  };

  return (
    <>
      <Link
        href="/projects"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> All projects
      </Link>

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-4">
          <span
            className="flex size-14 items-center justify-center rounded-2xl text-white"
            style={{ backgroundColor: project.color }}
          >
            <FolderKanban className="size-7" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-3xl font-semibold tracking-tight text-entity-project">{project.name}</h1>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                      aria-label="Change project status"
                    />
                  }
                >
                  <SiteStatusBadge status={project.status} /> <ChevronDown className="size-3.5 text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-44">
                  <DropdownMenuRadioGroup
                    value={project.status}
                    onValueChange={v =>
                      attempt("Updating project status", () => setProjectStatus(project.id, v as SiteStatus), {
                        targetType: "project",
                        targetId: project.id,
                        changes: describeChanges([{ label: "status", before: project.status, after: String(v) }]),
                      })
                    }
                  >
                    {(["planning", "active", "paused", "completed"] as const).map(status => (
                      <DropdownMenuRadioItem key={status} value={status} className="capitalize">
                        {status}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <span>{projectSites.length} sites</span>
              <span aria-hidden="true">·</span>
              <ManagerName name={project.manager} emptyLabel="No project manager" />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setStockDialog({ open: true, item: null })}>
            <PackagePlus /> Add project stock
          </Button>
          <Button variant="outline" onClick={() => setAddSiteOpen(true)}>
            <Building2 /> Add site
          </Button>
          <Button
            variant="outline"
            onClick={() => setAllocDialog({ open: true, allocation: null })}
            disabled={!items.length}
          >
            <Boxes /> Allocate to site
          </Button>
          <Button
            onClick={() => setUsageDialog({ open: true })}
            disabled={allocations.length === 0}
          >
            <Plus /> Record usage
          </Button>
          <Button
            variant="outline"
            className="rounded-xl bg-card text-danger hover:bg-danger/10 hover:text-danger"
            onClick={() => setConfirmingDelete(true)}
          >
            <Trash2 className="size-4" /> Delete project
          </Button>
        </div>
      </div>

      <AssignedPeoplePanel key={project.id} scopeId={`project:${project.id}`} scopeName={project.name} people={allPeople} sites={projectSites} project className="mb-5" />

      {/* Inventory summary strip */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="surface rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Package className="size-4 text-primary" /> Project stock
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight">{items.length}</div>
          <div className="text-xs text-muted-foreground">total stock items</div>
        </div>
        <div className="surface rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Boxes className="size-4 text-primary" /> Site allocations
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight">{allocations.length}</div>
          <div className="text-xs text-muted-foreground">across {projectSites.length} sites</div>
        </div>
        <div className="surface rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <History className="size-4 text-primary" /> Usage entries
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight">{usage.length}</div>
          <div className="text-xs text-muted-foreground">recorded consumptions</div>
        </div>
        <div
          className={cn(
            "surface rounded-2xl p-4",
            supervisorUpdatesCount > 0 && "field-updated border-field-update/40"
          )}
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-field-update">
            <Sparkles className="size-4 text-field-update" /> On-site updates
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight">{supervisorUpdatesCount}</div>
          <div className="text-xs text-field-update/80">
            {supervisorUpdatesCount > 0 ? "highlighted in violet" : "no highlighted updates"}
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel
          title="Project stock"
          description="Select a stock item to see its site distribution. Use the action buttons to edit or delete."
        >
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No stock has been added yet.</p>
          ) : (
            <ul className="divide-y">
              {items.map(item => <ProjectStockRow key={item.id} item={item} onView={() => setStockDistributionId(item.id)} onEdit={() => setStockDialog({ open: true, item })} onDelete={() => setDeletingStock(item)} />)}
            </ul>
          )}
        </Panel>

        <Panel
          title="Site allocations"
          description="Allocated stock per site. Admins can edit quantities and review inventory updates."
        >
          {allocations.length === 0 ? (
            <p className="text-sm text-muted-foreground">Allocate project stock to a site to make it available there.</p>
          ) : (
            <ul className="divide-y">
              {allocations.map(item => {
                const left = availableAtSite(item);
                const highlighted = isSupervisorHighlighted(item);
                return (
                  <li
                    key={item.id}
                    className={cn(
                      "space-y-2 py-3.5",
                      highlighted && "field-updated -mx-3 rounded-xl px-3"
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">{item.name}</span>
                          <StockAlertBadge total={item.quantity} available={left} outLabel="Depleted" />
                        </div>
                        <Link
                          href={`/sites/${item.siteId}`}
                          className="text-xs font-semibold text-primary hover:underline"
                        >
                          <EntityName kind="site">{siteName(item.siteId)}</EntityName>
                        </Link>
                        {item.supervisorNote && (
                          <p className="mt-0.5 text-xs text-muted-foreground">{item.supervisorNote}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="mr-1 text-right">
                          <div className={cn("font-semibold tabular-nums", left < 0 && "text-danger")}>
                            {left < 0 ? `${formatQuantity(left)} ${item.unit}` : `${formatQuantity(left)} ${item.unit} left`}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            of {formatQuantity(item.quantity)} ({formatQuantity(item.usedQuantity)} used)
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="rounded-lg"
                          title="Edit site allocation"
                          onClick={() => setAllocDialog({ open: true, allocation: item })}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="rounded-lg text-muted-foreground hover:text-danger"
                          title="Remove allocation"
                          onClick={() => setDeletingAlloc(item)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                    <InventoryProgressBar total={item.quantity} used={item.usedQuantity} />
                    <SupervisorUpdateBadge item={item} collectionName="siteInventory" id={item.id} compact />
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title="Usage history"
          description="Every consumption record is retained with its actor, site, and proof photos."
          bodyClassName="p-0"
        >
          <ul className="divide-y">
            {usage.length === 0 ? (
              <li className="p-5 text-sm text-muted-foreground">No usage recorded yet.</li>
            ) : (
              usage.map(entry => {
                const proofPhotos = entry.proofPhotoIds
                  .map(pid => photoById.get(pid))
                  .filter((p): p is SitePhoto => p != null);
                return (
                  <li
                    key={entry.id}
                    className={cn("p-4", entry.actorRole !== "admin" && "bg-field-update-soft")}
                  >
                    <div className="flex justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">
                            −{formatQuantity(entry.quantity)} {entry.unit} · {entry.name}
                          </span>
                          <ActorRoleBadge role={entry.actorRole} />
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          <Link href={`/sites/${entry.siteId}`} className="font-semibold hover:text-primary">
                            <EntityName kind="site">{siteName(entry.siteId)}</EntityName>
                          </Link>{" "}
                          · {entry.actorName || "Unknown"} · {formatDateTime(entry.at)}
                        </div>
                        {entry.note && <p className="mt-1 text-sm text-muted-foreground">{entry.note}</p>}
                      </div>
                      {proofPhotos.length > 0 && (
                        <div className="flex shrink-0 flex-wrap gap-1.5">
                          {proofPhotos.map(ph => (
                            <button
                              key={ph.id}
                              type="button"
                              onClick={() => setProof({ photos: proofPhotos, openId: ph.id })}
                              className="relative size-11 overflow-hidden rounded-md border border-border"
                              aria-label="Open proof photo"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element -- remote thumbnail */}
                              <img src={ph.thumbUrl} alt="" className="size-full object-cover" />
                              <Camera className="absolute right-0.5 bottom-0.5 size-2.5 text-white drop-shadow" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </Panel>

        <Panel
          title="Sites"
          description="Sites under this project."
          action={
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => openCreateSite(id)}>
                <Plus /> Create site
              </Button>
              <Button variant="outline" size="sm" onClick={() => setAttachOpen(true)}>
                Attach existing
              </Button>
            </div>
          }
        >
          {projectSites.length === 0 ? (
            <p className="text-sm text-muted-foreground">Create a site and select this project.</p>
          ) : (
            <ul className="divide-y">
              {projectSites.map(site => {
                const siteAllocations = allocations.filter(a => a.siteId === site.id);
                const hasAllocations = siteAllocations.length > 0;

                return (
                  <li key={site.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <Link href={`/sites/${site.id}`} className="font-semibold hover:text-primary">
                        <EntityName kind="site">{site.name}</EntityName>
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {site.code} · {site.manager || "No manager"}
                        {hasAllocations && (
                          <span className="ml-2 inline-flex items-center gap-1 font-medium text-warning">
                            <Boxes className="size-3" /> {siteAllocations.length} stock item(s)
                          </span>
                        )}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="rounded-lg text-muted-foreground hover:bg-muted hover:text-danger"
                      title={`Remove ${site.name} from this project`}
                      onClick={() => setSiteToRemove(site)}
                    >
                      <X className="size-3.5" /> Remove
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <ProjectStockDistributionSheet key={stockDistributionId ?? "closed"} item={items.find(item => item.id === stockDistributionId) ?? null} allocations={allocations} sites={projectSites} onClose={() => setStockDistributionId(null)} />

      <Dialog open={attachOpen} onOpenChange={setAttachOpen}>
        <DialogContent>
          <DialogTitle>Attach unassigned site</DialogTitle>
          <DialogDescription>
            Only sites that are not in a project can be attached; a site belongs to one project.
          </DialogDescription>
          <div className="space-y-2 pt-2">
            {sites.filter(site => !site.projectId).length === 0 ? (
              <p className="text-sm text-muted-foreground">No unassigned sites available.</p>
            ) : (
              sites
                .filter(site => !site.projectId)
                .map(site => (
                  <Button
                    key={site.id}
                    variant="outline"
                    className="w-full justify-start"
                    onClick={async () => {
                      const result = await attempt(
                        "Attaching site",
                        () => setSiteProject(site.id, id),
                        { targetType: "site", targetId: site.id, note: site.name }
                      );
                      if (result) setAttachOpen(false);
                    }}
                  >
                    <EntityName kind="site">{site.name}</EntityName>
                  </Button>
                ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ProjectStockDialog
        open={stockDialog.open}
        onOpenChange={open => setStockDialog(s => ({ ...s, open }))}
        projects={projects}
        fixedProjectId={id}
        item={stockDialog.item}
      />

      <SiteAllocationDialog
        open={allocDialog.open}
        onOpenChange={open => setAllocDialog(s => ({ ...s, open }))}
        sites={projectSites}
        items={items}
        fixedProjectItemId={allocDialog.projectItemId}
        allocation={allocDialog.allocation}
      />

      <AddSiteToProjectDialog
        open={addSiteOpen}
        onOpenChange={setAddSiteOpen}
        fixedProjectId={project.id}
      />

      <InventoryUsageDialog
        open={usageDialog.open}
        onOpenChange={open => setUsageDialog(s => ({ ...s, open }))}
        allocations={allocations}
        photos={photos.filter(photo => projectSites.some(site => site.id === photo.siteId))}
        sites={projectSites}
        actor={{ id: admin.uid, name: admin.profile.name, role: "admin" }}
        initialAllocationId={usageDialog.allocationId}
      />

      {proof && (
        <DeletableLightbox
          photos={proof.photos}
          openId={proof.openId}
          onClose={() => setProof(null)}
          onChange={id => setProof(p => (p ? { ...p, openId: id } : p))}
        />
      )}

      <Dialog open={deletingStock != null} onOpenChange={open => !open && !busyAction && setDeletingStock(null)}>
        <DialogContent className="rounded-xl sm:max-w-[420px]">
          <DialogTitle>Delete project stock?</DialogTitle>
          <DialogDescription>
            {deletingStock && `${deletingStock.name} (${formatQuantity(deletingStock.quantity)} ${deletingStock.unit}). `}
            Only items with 0 site allocations can be deleted.
          </DialogDescription>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => setDeletingStock(null)} disabled={busyAction}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              disabled={busyAction}
              onClick={async () => {
                if (!deletingStock) return;
                setBusyAction(true);
                const res = await attempt(
                  `Deleted project stock "${deletingStock.name}"`,
                  () => deleteProjectStock(deletingStock.id),
                  { targetType: "inventory", targetId: deletingStock.id }
                );
                setBusyAction(false);
                if (res) toast.success("Project stock deleted");
                setDeletingStock(null);
              }}
            >
              <Trash2 /> Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={deletingAlloc != null} onOpenChange={open => !open && !busyAction && setDeletingAlloc(null)}>
        <DialogContent className="rounded-xl sm:max-w-[420px]">
          <DialogTitle>Remove site allocation?</DialogTitle>
          <DialogDescription>
            {deletingAlloc && `${deletingAlloc.name} (${formatQuantity(deletingAlloc.quantity)} ${deletingAlloc.unit}) at ${siteName(deletingAlloc.siteId)}. `}
            Its quantity will return to the unallocated project pool.
          </DialogDescription>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => setDeletingAlloc(null)} disabled={busyAction}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              disabled={busyAction}
              onClick={async () => {
                if (!deletingAlloc) return;
                setBusyAction(true);
                const res = await attempt(
                  `Deleted site allocation "${deletingAlloc.name}"`,
                  () => deleteSiteAllocation(deletingAlloc.id),
                  { targetType: "inventory", targetId: deletingAlloc.id }
                );
                setBusyAction(false);
                if (res) toast.success("Site allocation removed");
                setDeletingAlloc(null);
              }}
            >
              <Trash2 /> Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={siteToRemove != null} onOpenChange={open => !open && !removingSite && setSiteToRemove(null)}>
        <DialogContent className="sm:max-w-md">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
              <Building2 className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-lg font-semibold">
                Remove <EntityName kind="site">{siteToRemove?.name}</EntityName> from project?
              </DialogTitle>
              <DialogDescription className="mt-1 text-sm text-muted-foreground">
                The site will become an independent unassigned site. None of its photos, check-in history, or crew assignments will be deleted.
              </DialogDescription>
            </div>
          </div>

          {siteToRemove && allocations.filter(a => a.siteId === siteToRemove.id).length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning-soft p-3 text-xs text-warning-foreground font-semibold">
              <Boxes className="size-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Active project material allocations</div>
                <div className="mt-0.5 font-normal opacity-90">
                  This site has {allocations.filter(a => a.siteId === siteToRemove.id).length} active project stock allocation(s). Please move or clear those allocations before removing it from this project.
                </div>
              </div>
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <Button
              variant="outline"
              className="flex-1 rounded-xl"
              onClick={() => setSiteToRemove(null)}
              disabled={removingSite}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="flex-1 rounded-xl shadow-glow"
              disabled={
                removingSite ||
                (siteToRemove != null && allocations.some(a => a.siteId === siteToRemove.id))
              }
              onClick={async () => {
                if (!siteToRemove) return;
                setRemovingSite(true);
                const target = siteToRemove;
                const result = await attempt(
                  "Removing site from project",
                  () => setSiteProject(target.id, undefined),
                  {
                    targetType: "site",
                    targetId: target.id,
                    note: `${target.name} removed from ${project.name}`,
                  }
                );
                setRemovingSite(false);
                if (result) {
                  setSiteToRemove(null);
                  toast.success(`${target.name} removed from project`, {
                    description: `${target.name} is now an unassigned independent site.`,
                  });
                }
              }}
            >
              {removingSite ? <Loader2 className="animate-spin size-4" /> : <X className="size-4" />}
              Remove from project
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <DeleteProjectDialog
        open={confirmingDelete}
        project={project}
        projectSites={projectSites}
        items={items}
        allocations={allocations}
        sessions={sessions}
        photos={photos}
        crew={crew}
        busy={deleting}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={onConfirmDelete}
      />
    </>
  );
}
