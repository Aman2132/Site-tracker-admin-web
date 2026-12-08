"use client";

import { describeChanges } from "@/lib/auditLog";
import { AlertTriangle, ArrowLeft, Boxes, Building2, CalendarDays, Camera, ChevronDown, Clock, Crosshair, FolderKanban, ImageIcon, Pencil, Plus, Trash2, UserPlus, UserRound, Users } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useAdmin, useIsSuperadmin } from "@/components/auth/AuthProvider";
import { BarCompare } from "@/components/charts/BarCompare";
import { ActivityFeed } from "@/components/domain/ActivityFeed";
import { AssignCrewSheet } from "@/components/domain/AssignSheet";
import { DeletableLightbox } from "@/components/domain/DeletableLightbox";
import { DeleteRecordDialog } from "@/components/domain/DeleteRecordDialog";
import { EmptyState, Panel } from "@/components/domain/Panel";
import { PersonAvatar } from "@/components/domain/PersonAvatar";
import { PhotoThumb } from "@/components/domain/PhotoThumb";
import {
  ActorRoleBadge,
  InventoryProgressBar,
  InventoryUsageDialog,
  SiteAllocationDialog,
  StockAlertBadge,
  SupervisorUpdateBadge,
} from "@/components/domain/ProjectInventoryDialogs";
import { CrewMap } from "@/components/domain/CrewMap";
import { SiteStatusBadge } from "@/components/domain/SiteStatusBadge";
import { StatusChip } from "@/components/domain/StatusDot";
import { useDialogs } from "@/components/layout/DialogsProvider";
import { CountUp, Stagger, StaggerItem } from "@/components/motion";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDate, formatDateTime, formatHours, formatWeekday, plural, timeAgo } from "@/lib/format";
import { hoursOnDay, isOnShift, lastNDays } from "@/lib/insights";
import { formatQuantity } from "@/lib/inventory";
import { availableAtSite, isSupervisorHighlighted, siteConsumptionPercent } from "@/lib/projectInventory";
import { DAY, HOUR, dayStart } from "@/lib/time";
import { attempt, useLiveStore, useNow } from "@/lib/store";
import { useTarget } from "@/lib/useTarget";
import { cn } from "@/lib/utils";

import type { SiteInventoryAllocation, SitePhoto, SiteStatus } from "@/types/domain";

export function SiteDetailView({ id }: { id: string }) {
  const {
    sites,
    projects,
    projectInventory,
    siteInventory,
    inventoryUsage,
    inventory,
    roster: crew,
    sessions,
    photos,
    events,
    setSiteStatus,
    setSiteProject,
    deleteSite,
    deleteSiteAllocation,
  } = useLiveStore();
  const now = useNow();
  const admin = useAdmin();
  const { openAddCrew } = useDialogs();
  const assign = useTarget();
  const router = useRouter();
  const isSuperadmin = useIsSuperadmin();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  const [allocDialog, setAllocDialog] = useState<{ open: boolean; allocation?: SiteInventoryAllocation | null }>({
    open: false,
    allocation: null,
  });
  const [usageDialog, setUsageDialog] = useState<{ open: boolean; allocationId?: string }>({ open: false });
  const [deletingAlloc, setDeletingAlloc] = useState<SiteInventoryAllocation | null>(null);
  const [busyAlloc, setBusyAlloc] = useState(false);
  const [proof, setProof] = useState<{ photos: SitePhoto[]; openId: string } | null>(null);
  const site = sites.find(s => s.id === id);

  const siteAllocations = useMemo(
    () =>
      siteInventory
        .filter(a => a.siteId === id)
        .sort(
          (a, b) =>
            Number(isSupervisorHighlighted(b)) - Number(isSupervisorHighlighted(a)) ||
            b.allocatedAt - a.allocatedAt
        ),
    [siteInventory, id]
  );
  const siteUsage = useMemo(() => inventoryUsage.filter(u => u.siteId === id), [inventoryUsage, id]);
  const siteLegacyInventory = useMemo(() => inventory.filter(i => i.siteId === id), [inventory, id]);
  const photoById = useMemo(() => new Map(photos.map(p => [p.id, p])), [photos]);

  const data = useMemo(() => {
    if (!site) return null;
    const siteSessions = sessions.filter(s => s.siteId === site.id);
    const days = lastNDays(7);
    const today = dayStart(now);
    const sitePhotos = photos.filter(p => p.siteId === site.id);
    return {
      perDay: days.map(day => ({
        label: formatWeekday(day),
        full: formatDate(day),
        value: Math.round((hoursOnDay(siteSessions, day) / HOUR) * 10) / 10,
        color: site.color,
      })),
      hoursToday: hoursOnDay(siteSessions, today),
      hoursWeek: days.reduce((s, d) => s + hoursOnDay(siteSessions, d), 0),
      todayHoursBy: (personId: string) => hoursOnDay(siteSessions.filter(s => s.personId === personId), today),
      photos: sitePhotos,
      photosWeek: sitePhotos.filter(p => p.takenAt >= days[0]).length,
      events: events.filter(e => e.siteId === site.id && e.at > now - 2 * DAY).slice(0, 14),
    };
  }, [site, sessions, photos, events, now]);

  if (!site || !data) {
    return (
      <EmptyState
        icon={<Building2 className="size-6" />}
        title="Site not found"
        description="It may have been removed, or the link is wrong."
        action={
          <Link href="/sites" className={cn(buttonVariants({ variant: "outline" }), "rounded-xl")}>
            Back to sites
          </Link>
        }
      />
    );
  }

  const assigned = crew.filter(c => c.siteIds.includes(site.id) && c.status !== "deactivated");
  const here = crew.filter(c => isOnShift(c) && c.currentSiteId === site.id);
  const gallery = data.photos.slice(0, 8);
  const project = projects.find(value => value.id === site.projectId);
  const projectStockForSite = project ? projectInventory.filter(item => item.projectId === project.id) : [];
  const hasProjectStock = siteAllocations.length > 0;
  const changeProject = (projectId?: string) => {
    if (hasProjectStock) {
      toast.error("This site has project stock", { description: "It cannot move projects while it has inventory allocations. Move or close those allocations first." });
      return;
    }
    if (projectId === site.projectId) return;
    const nextName = projectId ? projects.find(value => value.id === projectId)?.name ?? "project" : "No project";
    void attempt("Updating project", () => setSiteProject(site.id, projectId), {
      targetType: "site",
      targetId: site.id,
      changes: describeChanges([{ label: "project", before: project?.name, after: nextName }]),
    }).then(result => {
      if (result) toast.success("Site project updated", { description: `${site.name} is now under ${nextName}.` });
    });
  };

  return (
    <>
      <Link href="/sites" className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="size-4" /> All sites
      </Link>

      <Stagger className="grid gap-5">
        <StaggerItem>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex items-center gap-4">
              <motion.span
                initial={{ scale: 0.6, rotate: -12 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 300, damping: 18 }}
                className="flex size-14 shrink-0 items-center justify-center rounded-2xl text-white shadow-lift"
                style={{ backgroundColor: site.color }}
              >
                <Building2 className="size-6" />
              </motion.span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{site.name}</h1>
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<button type="button" className="inline-flex items-center gap-1 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label="Change status" />}>
                      <SiteStatusBadge status={site.status} /> <ChevronDown className="size-3.5 text-muted-foreground" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-44">
                      <DropdownMenuRadioGroup
                        value={site.status}
                        onValueChange={v => attempt("Updating status", () => setSiteStatus(site.id, v as SiteStatus), { targetType: "site", targetId: site.id, changes: describeChanges([{ label: "status", before: site.status, after: String(v) }]) })}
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
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs">{site.code}</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<button type="button" className="inline-flex items-center gap-1.5 font-semibold text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50" aria-label="Change project" />}>
                      <FolderKanban className="size-4" /> {project?.name ?? "No project"} <ChevronDown className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56">
                      <DropdownMenuRadioGroup value={site.projectId ?? "none"} onValueChange={value => changeProject(value === "none" ? undefined : value)}>
                        <DropdownMenuRadioItem value="none">No project</DropdownMenuRadioItem>
                        {projects.map(value => <DropdownMenuRadioItem key={value.id} value={value.id}>{value.name}</DropdownMenuRadioItem>)}
                      </DropdownMenuRadioGroup>
                      {hasProjectStock && <p className="px-2 py-1.5 text-xs text-muted-foreground">Inventory allocations lock this site to its current project.</p>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  {site.manager && <span className="inline-flex items-center gap-1.5"><UserRound className="size-4" /> {site.manager}</span>}
                  <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" /> Since {formatDate(site.startedAt)}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="lg" className="rounded-xl bg-card" onClick={() => assign.show(site.id)}>
                <Users /> Assign crew
              </Button>
              <Button size="lg" className="rounded-xl px-4 shadow-glow" onClick={() => openAddCrew(site.id)}>
                <UserPlus /> Add crew
              </Button>
              {isSuperadmin && (
                <Button variant="outline" size="lg" className="rounded-xl bg-card text-danger" onClick={() => setConfirmingDelete(true)}>
                  <Trash2 /> Delete
                </Button>
              )}
            </div>
          </div>
        </StaggerItem>

        <StaggerItem className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
          <Panel
            title="Site inventory & allocations"
            description={
              project
                ? `${siteAllocations.length} allocated item(s) from ${project.name}${
                    siteAllocations.length > 0 ? ` · ${siteConsumptionPercent(siteAllocations)}% consumed` : ""
                  }`
                : "Attach this site to a project to allocate project stock."
            }
            action={
              <div className="flex flex-wrap gap-2">
                {project && projectStockForSite.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-lg"
                    onClick={() => setAllocDialog({ open: true, allocation: null })}
                  >
                    <Boxes /> Allocate stock
                  </Button>
                )}
                {siteAllocations.length > 0 && (
                  <Button
                    size="sm"
                    className="rounded-lg"
                    onClick={() => setUsageDialog({ open: true })}
                  >
                    <Plus /> Record usage
                  </Button>
                )}
                <Link
                  href="/inventory"
                  className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "rounded-lg")}
                >
                  Open inventory
                </Link>
              </div>
            }
          >
            {siteAllocations.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {project
                  ? "No project stock has been allocated to this site yet."
                  : "This site is not attached to a project yet."}
              </p>
            ) : (
              <ul className="divide-y">
                {siteAllocations.map(alloc => {
                  const left = availableAtSite(alloc);
                  const highlighted = isSupervisorHighlighted(alloc);
                  return (
                    <li
                      key={alloc.id}
                      className={cn(
                        "space-y-2 py-3.5",
                        highlighted && "-mx-3 rounded-xl bg-warning-soft/35 px-3"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{alloc.name}</span>
                            <StockAlertBadge total={alloc.quantity} available={left} outLabel="Depleted" />
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Allocated {formatDateTime(alloc.allocatedAt)}
                          </div>
                          {alloc.supervisorNote && (
                            <p className="mt-0.5 text-xs text-muted-foreground">{alloc.supervisorNote}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <div className="mr-1 text-right">
                            <div className={cn("font-semibold tabular-nums", left < 0 && "text-danger")}>
                              {left < 0 ? `${formatQuantity(left)} ${alloc.unit}` : `${formatQuantity(left)} ${alloc.unit} left`}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              of {formatQuantity(alloc.quantity)} ({formatQuantity(alloc.usedQuantity)} used)
                            </div>
                          </div>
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
                      <SupervisorUpdateBadge item={alloc} collectionName="siteInventory" id={alloc.id} compact />
                    </li>
                  );
                })}
              </ul>
            )}

            {siteLegacyInventory.length > 0 && (
              <div className="mt-4 border-t border-border pt-4">
                <div className="mb-2 flex items-center justify-between text-xs font-bold tracking-wide text-muted-foreground uppercase">
                  <span>Legacy deliveries ({siteLegacyInventory.length})</span>
                  <Link href="/inventory" className="text-primary hover:underline">
                    Manage in Inventory
                  </Link>
                </div>
                <ul className="space-y-2">
                  {siteLegacyInventory.slice(0, 5).map(entry => (
                    <li
                      key={entry.id}
                      className={cn(
                        "rounded-xl border border-border p-2.5 text-xs",
                        isSupervisorHighlighted(entry) && "border-warning/40 bg-warning-soft/35"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{entry.name}</span>
                        <span className="tabular-nums font-semibold">
                          {formatQuantity(entry.quantity)} {entry.unit} ({formatQuantity(entry.usedQuantity)} used)
                        </span>
                      </div>
                      <div className="mt-1">
                        <SupervisorUpdateBadge item={entry} collectionName="inventory" id={entry.id} compact />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>

          <Panel
            title="Site usage history"
            description={`${siteUsage.length} recorded consumption ${siteUsage.length === 1 ? "entry" : "entries"}`}
          >
            {siteUsage.length === 0 ? (
              <p className="text-sm text-muted-foreground">No usage recorded at this site yet.</p>
            ) : (
              <ul className="max-h-[420px] divide-y overflow-y-auto pr-1 scrollbar-thin">
                {siteUsage.map(entry => {
                  const proofPhotos = entry.proofPhotoIds
                    .map(pid => photoById.get(pid))
                    .filter((p): p is SitePhoto => p != null);
                  return (
                    <li
                      key={entry.id}
                      className={cn("py-3", entry.actorRole === "supervisor" && "-mx-2 rounded-lg bg-warning-soft/25 px-2")}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">
                              −{formatQuantity(entry.quantity)} {entry.unit} · {entry.name}
                            </span>
                            <ActorRoleBadge role={entry.actorRole} />
                          </div>
                          <div className="mt-0.5 text-xs text-muted-foreground">
                            {entry.actorName || "Unknown"} · {formatDateTime(entry.at)}
                          </div>
                          {entry.note && <p className="mt-1 text-xs text-muted-foreground">{entry.note}</p>}
                        </div>
                        {proofPhotos.length > 0 && (
                          <div className="flex shrink-0 gap-1">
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
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </StaggerItem>

        <StaggerItem className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            { label: "Working now", icon: Users, value: here.length, suffix: ` / ${assigned.length}` },
            { label: "Hours today", icon: Clock, value: data.hoursToday / HOUR, decimals: 1, suffix: "h" },
            { label: "Hours this week", icon: CalendarDays, value: data.hoursWeek / HOUR, decimals: 0, suffix: "h" },
            { label: "Photos this week", icon: ImageIcon, value: data.photosWeek },
          ].map(stat => (
            <div key={stat.label} className="surface rounded-2xl p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <stat.icon className="size-4" style={{ color: site.color }} /> {stat.label}
              </div>
              <div className="mt-2 text-2xl font-semibold tracking-tight">
                <CountUp value={stat.value} decimals={stat.decimals ?? 0} suffix={stat.suffix} />
              </div>
            </div>
          ))}
        </StaggerItem>

        <StaggerItem className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
          <Panel title="Crew on the map" description="Last reported positions of the people assigned here" bodyClassName="pt-4">
            <CrewMap crew={assigned} sites={sites} fitKey={site.id} className="h-[340px] w-full" />
          </Panel>

          <Panel title="Working now" description={`${here.length} checked in here`}>
            {here.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nobody is checked in here at the moment.</p>
            ) : (
              <ul className="space-y-1.5">
                {here.map((p, i) => (
                  <motion.li key={p.id} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.25 + i * 0.06 }}>
                    <Link href={`/crew/${p.id}`} className="flex items-center gap-3 rounded-xl p-2.5 transition-colors hover:bg-muted">
                      <PersonAvatar person={p} size="sm" showStatus />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold">{p.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {p.jobTitle} · {p.status === "idle" ? `idle ${timeAgo(p.lastSeenAt)}` : `updated ${timeAgo(p.lastSeenAt)}`}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                        <Crosshair className="size-3.5" />±{p.accuracy} m
                      </span>
                    </Link>
                  </motion.li>
                ))}
              </ul>
            )}
          </Panel>
        </StaggerItem>

        <StaggerItem className="grid gap-5 xl:grid-cols-[1fr_1.4fr]">
          <Panel title="Crew hours at this site" description="Last 7 days">
            <BarCompare data={data.perDay} valueLabel="Hours" formatValue={v => `${v}h`} height={250} />
          </Panel>
          <Panel
            title="Assigned crew"
            description={plural(assigned.length, "person", "people")}
            action={<Button variant="ghost" size="sm" className="rounded-lg" onClick={() => assign.show(site.id)}>Manage</Button>}
          >
            <div className="overflow-x-auto scrollbar-thin">
              <table className="w-full min-w-[480px] text-sm">
                <tbody>
                  {assigned.map(p => (
                    <tr key={p.id} className="border-b border-border/70 last:border-0">
                      <td className="py-2.5 pr-3">
                        <Link href={`/crew/${p.id}`} className="flex items-center gap-3 hover:text-primary">
                          <PersonAvatar person={p} size="sm" />
                          <div>
                            <div className="font-bold">{p.name}</div>
                            <div className="text-xs text-muted-foreground">{p.jobTitle}</div>
                          </div>
                        </Link>
                      </td>
                      <td className="px-3 py-2.5"><StatusChip status={p.status} since={p.lastSeenAt} /></td>
                      <td className="px-3 py-2.5 text-right text-xs whitespace-nowrap text-muted-foreground">
                        {data.todayHoursBy(p.id) > 0 && (
                          <>
                            <b className="text-sm text-foreground tabular-nums">{formatHours(data.todayHoursBy(p.id))}</b> today
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </StaggerItem>

        <StaggerItem className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
          <Panel
            title="Site photos"
            description={`${data.photos.length} geotagged captures`}
            action={
              <Link href={`/photos?site=${site.id}`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "rounded-lg")}>
                View all
              </Link>
            }
          >
            {gallery.length ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {gallery.map((p, i) => (
                  <PhotoThumb key={p.id} photo={p} index={i} onOpen={ph => setOpenPhoto(ph.id)} className="aspect-[4/3]" />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No photos from this site yet.</p>
            )}
          </Panel>
          <Panel title="Site activity" description="Last 48 hours">
            {data.events.length ? (
              <div className="max-h-[340px] overflow-y-auto pr-1 scrollbar-thin">
                <ActivityFeed events={data.events} compact showSite={false} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Quiet here.</p>
            )}
          </Panel>
        </StaggerItem>
      </Stagger>

      <DeleteRecordDialog
        open={confirmingDelete}
        title={`Delete ${site.name} permanently?`}
        confirmWord={site.name}
        busy={deleting}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={async () => {
          setDeleting(true);
          const done = await attempt("Deleting a site", () => deleteSite(site.id), { targetType: "site", targetId: site.id, note: site.name });
          setDeleting(false);
          if (!done) return;
          setConfirmingDelete(false);
          toast.success(`${site.name} deleted`);
          router.push("/sites");
        }}
      >
        <div className="space-y-3">
          {here.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft p-2.5 text-xs text-danger font-semibold">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Active crew on shift: {here.length} {here.length === 1 ? "person" : "people"}</div>
                <div className="mt-0.5 font-normal opacity-90">
                  {here.map(c => c.name.split(" ")[0]).join(", ")} will be disconnected from this site on their mobile app immediately.
                </div>
              </div>
            </div>
          )}

          {siteInventory.some(a => a.siteId === site.id) && (
            <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft p-2.5 text-xs text-warning-foreground font-semibold">
              <Boxes className="size-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Active material stock allocations</div>
                <div className="mt-0.5 font-normal opacity-90">
                  Material stock allocated to this site will be removed and unreserved in the parent project.
                </div>
              </div>
            </div>
          )}

          <p className="text-sm">
            Please confirm that you want to permanently delete <b>{site.name}</b> and all of its associated records. This action is irreversible and will erase:
          </p>

          <ul className="list-disc pl-4 text-xs space-y-1 text-muted-foreground">
            <li><b>{data.photos.length} geotagged site photos</b> (original image files and thumbnails in cloud storage will be permanently wiped)</li>
            <li><b>{sessions.filter(s => s.siteId === site.id).length} check-in sessions & work hours</b></li>
            <li><b>{inventory.filter(i => i.siteId === site.id).length} logged delivery & inventory entries</b></li>
            <li><b>{data.events.length} activity feed records</b></li>
            <li>Site assignments ({assigned.length} crew {assigned.length === 1 ? "member" : "members"} will have this site unassigned)</li>
          </ul>
        </div>
      </DeleteRecordDialog>
      <AssignCrewSheet key={assign.key} siteId={assign.id} open={assign.open} onOpenChange={assign.setOpen} />
      <DeletableLightbox photos={gallery} openId={openPhoto} onClose={() => setOpenPhoto(null)} onChange={setOpenPhoto} />
      {proof && (
        <DeletableLightbox
          photos={proof.photos}
          openId={proof.openId}
          onClose={() => setProof(null)}
          onChange={id => setProof(p => (p ? { ...p, openId: id } : p))}
        />
      )}
      <SiteAllocationDialog
        open={allocDialog.open}
        onOpenChange={open => setAllocDialog(s => ({ ...s, open }))}
        sites={[site]}
        items={projectStockForSite}
        fixedSiteId={site.id}
        allocation={allocDialog.allocation}
      />
      <InventoryUsageDialog
        open={usageDialog.open}
        onOpenChange={open => setUsageDialog(s => ({ ...s, open }))}
        allocations={siteAllocations}
        photos={data.photos}
        sites={[site]}
        actor={{ id: admin.uid, name: admin.profile.name, role: "admin" }}
        initialAllocationId={usageDialog.allocationId}
      />
      <Dialog open={deletingAlloc != null} onOpenChange={open => !open && !busyAlloc && setDeletingAlloc(null)}>
        <DialogContent className="rounded-xl sm:max-w-[420px]">
          <DialogTitle>Remove site allocation?</DialogTitle>
          <DialogDescription>
            {deletingAlloc && `${deletingAlloc.name} (${formatQuantity(deletingAlloc.quantity)} ${deletingAlloc.unit}). `}
            Its quantity will return to the parent project&apos;s unallocated pool.
          </DialogDescription>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => setDeletingAlloc(null)} disabled={busyAlloc}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              disabled={busyAlloc}
              onClick={async () => {
                if (!deletingAlloc) return;
                setBusyAlloc(true);
                const res = await attempt(
                  `Deleted site allocation "${deletingAlloc.name}"`,
                  () => deleteSiteAllocation(deletingAlloc.id),
                  { targetType: "inventory", targetId: deletingAlloc.id }
                );
                setBusyAlloc(false);
                if (res) toast.success("Site allocation removed");
                setDeletingAlloc(null);
              }}
            >
              <Trash2 /> Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
