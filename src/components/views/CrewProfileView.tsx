"use client";

import {
  ArrowLeft,
  Building2,
  CalendarDays,
  Clock,
  Download,
  CopyX,
  Crosshair,
  ImageIcon,
  Mail,
  Pencil,
  MailPlus,
  Navigation,
  Phone,
  Timer,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { describeChanges, describeFields } from "@/lib/auditLog";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useAdmin, useIsSuperadmin } from "@/components/auth/AuthProvider";
import { BarCompare } from "@/components/charts/BarCompare";
import { ActivityFeed } from "@/components/domain/ActivityFeed";
import { AssignSitesSheet } from "@/components/domain/AssignSheet";
import { EditCrewDialog } from "@/components/domain/EditCrewDialog";
import { BatteryMeter } from "@/components/domain/BatteryMeter";
import { CrewMap } from "@/components/domain/CrewMap";
import { crewDirectionsUrl, hasPosition } from "@/components/domain/crewMapShared";
import { DeleteRecordDialog } from "@/components/domain/DeleteRecordDialog";
import { DeletableLightbox } from "@/components/domain/DeletableLightbox";
import { EmptyState, Panel } from "@/components/domain/Panel";
import { PersonAvatar } from "@/components/domain/PersonAvatar";
import { PhotoThumb } from "@/components/domain/PhotoThumb";
import { PresenceTimeline } from "@/components/domain/PresenceTimeline";
import { SessionEditDialog } from "@/components/domain/SessionEditDialog";
import { StatusChip } from "@/components/domain/StatusDot";
import { CountUp, Stagger, StaggerItem } from "@/components/motion";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatClock, formatDate, formatDateTime, formatDay, formatHours, formatTime, formatWeekday, hourOfDay, roleLabel, timeAgo } from "@/lib/format";
import { attendanceFor, isOnShift, lastNDays, overlappingSessionIds } from "@/lib/insights";
import { downloadCrewTimesheetCsv } from "@/lib/timesheetExport";
import { HOUR } from "@/lib/time";
import { attempt, useLiveStore, useNow } from "@/lib/store";
import { useTarget } from "@/lib/useTarget";
import { cn } from "@/lib/utils";

export function CrewProfileView({ id }: { id: string }) {
  const { crew, sites, sessions, photos, events, setCrewActive, resendInvite, updateSession, deletePerson } = useLiveStore();
  const now = useNow();
  const router = useRouter();
  const isSuperadmin = useIsSuperadmin();
  const { uid: myUid } = useAdmin();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const person = crew.find(c => c.id === id);
  const assign = useTarget();
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);

  const data = useMemo(() => {
    if (!person) return null;
    const days14 = lastNDays(14);
    const cells = attendanceFor(person.id, sessions, days14);
    const week = cells.slice(7);
    const present = cells.filter(c => c.sessions.length > 0);
    const arrivals = present.map(c => hourOfDay(c.firstIn!));
    const myPhotos = photos.filter(p => p.personId === person.id);
    const weekStart = days14[7];
    return {
      cells,
      week,
      weekHours: week.reduce((s, c) => s + c.workedMs, 0),
      daysPresent: present.length,
      lateDays: present.filter(c => c.late).length,
      avgArrival: arrivals.length ? arrivals.reduce((a, b) => a + b, 0) / arrivals.length : null,
      photos: myPhotos,
      weekPhotos: myPhotos.filter(p => p.takenAt >= weekStart).length,
      events: events.filter(e => e.personId === person.id).slice(0, 12),
      sessions: sessions.filter(s => s.personId === person.id),
      overlaps: overlappingSessionIds(sessions.filter(s => s.personId === person.id)),
    };
  }, [person, sessions, photos, events]);

  if (!person || !data) {
    return (
      <EmptyState
        icon={<Users className="size-6" />}
        title="Crew member not found"
        description="They may have been removed, or the link is wrong."
        action={
          <Link href="/crew" className={cn(buttonVariants({ variant: "outline" }), "rounded-xl")}>
            Back to crew
          </Link>
        }
      />
    );
  }

  const mySites = sites.filter(s => person.siteIds.includes(s.id));
  // One answer to "where are they now", shared with the status chip and the Assigned sites badge.
  const currentSite = isOnShift(person) ? sites.find(s => s.id === person.currentSiteId) : undefined;
  const deactivated = person.status === "deactivated";
  const directionsUrl = crewDirectionsUrl(person);

  return (
    <>
      <Link href="/crew" className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="size-4" /> All crew
      </Link>

      <Stagger className="grid gap-5">
        {/* Header */}
        <StaggerItem>
          <div className="surface relative overflow-hidden rounded-3xl">
            <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:px-8">
              <div className="shrink-0 rounded-full bg-card p-1.5 shadow-lift">
                <PersonAvatar person={person} size="xl" showStatus={person.status === "online" || person.status === "idle"} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{person.name}</h1>
                  <StatusChip status={person.status} since={person.lastSeenAt} />
                  {person.appRole !== "worker" && (
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-xs font-bold",
                        person.appRole === "supervisor"
                          ? "bg-warning-soft text-warning-foreground"
                          : "bg-accent text-primary"
                      )}
                    >
                      {roleLabel(person.appRole)}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-muted-foreground">
                  {[person.jobTitle, person.team].filter(Boolean).join(" · ")}
                  {currentSite && (
                    <>
                      {" "}· on site at <span className="font-semibold text-foreground">{currentSite.name}</span>
                    </>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted-foreground">
                  {person.email ? (
                    <a
                      href={`mailto:${person.email}`}
                      className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground hover:underline"
                      title="Send email"
                    >
                      <Mail className="size-4 text-primary" /> {person.email}
                    </a>
                  ) : null}
                  {person.phone ? (
                    <a
                      href={`tel:${person.phone}`}
                      className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground hover:underline"
                      title="Call phone"
                    >
                      <Phone className="size-4 text-primary" /> {person.phone}
                    </a>
                  ) : null}
                  {person.joinedAt != null && <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" /> Invited {formatDate(person.joinedAt)}</span>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="lg" className="rounded-xl bg-card" onClick={() => {
                  const days30 = lastNDays(30);
                  const res = downloadCrewTimesheetCsv({ person, sessions, sites, days: days30 });
                  toast.success(`Timesheet exported for ${person.name}`, {
                    description: `Last 30 days (${res.totalHours} total hours logged).`,
                  });
                }}>
                  <Download className="size-4" /> Export timesheet
                </Button>
                <Button variant="outline" size="lg" className="rounded-xl" onClick={() => setEditingProfile(true)}>
                  <Pencil /> Edit details
                </Button>
                {person.status === "invited" && (
                  <Button
                    variant="outline"
                    size="lg"
                    className="rounded-xl"
                    onClick={async () => {
                      if (!person.email) return toast.error("No email on file for this person.");
                      if (await attempt("Resending the invite", () => resendInvite(person.email), { targetType: "person", targetId: person.id, changes: describeFields([{ label: "sent to", value: person.email }]) }))
                        toast.success("Invite re-sent", { description: `New set-password link sent to ${person.email}.` });
                    }}
                  >
                    <MailPlus /> Resend invite
                  </Button>
                )}
                <Button variant="outline" size="lg" className="rounded-xl" onClick={() => assign.show(person.id)}>
                  <Building2 /> Assign sites
                </Button>
                <Button
                  variant={deactivated ? "default" : "destructive"}
                  size="lg"
                  className="rounded-xl"
                  onClick={async () => {
                    if (!(await attempt(deactivated ? "Reactivating" : "Deactivating", () => setCrewActive(person.id, person.name, deactivated), { targetType: "person", targetId: person.id, changes: describeChanges([{ label: "active", before: !deactivated, after: deactivated }]) }))) return;
                    toast(deactivated ? `${person.name} reactivated` : `${person.name} deactivated`);
                  }}
                >
                  {deactivated ? <UserCheck /> : <UserX />} {deactivated ? "Reactivate" : "Deactivate"}
                </Button>
                {isSuperadmin && person.id !== myUid && person.appRole !== "superadmin" && (
                  <Button variant="outline" size="lg" className="rounded-xl text-danger" onClick={() => setConfirmingDelete(true)}>
                    <Trash2 /> Delete
                  </Button>
                )}
              </div>
            </div>
          </div>
        </StaggerItem>

        {/* Stats */}
        <StaggerItem className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            { label: "Hours this week", icon: Timer, node: <CountUp value={data.weekHours / HOUR} decimals={1} suffix="h" /> },
            {
              label: "Avg. arrival",
              icon: Clock,
              node: <span>{data.avgArrival != null ? formatClock(data.avgArrival) : "—"}</span>,
              sub: data.lateDays ? `${data.lateDays} late day${data.lateDays > 1 ? "s" : ""} in 2 weeks` : "Always on time",
            },
            { label: "Photos this week", icon: ImageIcon, node: <CountUp value={data.weekPhotos} />, sub: `${data.photos.length} in total` },
            { label: "Days present", icon: CalendarDays, node: <CountUp value={data.daysPresent} suffix=" / 14" /> },
          ].map(stat => (
            <div key={stat.label} className="surface rounded-2xl p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <stat.icon className="size-4 text-primary" /> {stat.label}
              </div>
              <div className="mt-2 text-2xl font-semibold tracking-tight">{stat.node}</div>
              {stat.sub && <div className="mt-0.5 text-xs text-muted-foreground">{stat.sub}</div>}
            </div>
          ))}
        </StaggerItem>

        {/* Timeline + side */}
        <StaggerItem className="grid gap-5 xl:grid-cols-[1.7fr_1fr]">
          <Panel
            title="Online / offline — last 7 days"
            description="Each bar is a stretch of location sharing. Hover for exact times."
          >
            <PresenceTimeline cells={data.week} />
          </Panel>

          <div className="grid gap-5">
            <Panel title="Right now">
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Last update</dt>
                  <dd className="mt-0.5 font-bold">{person.status === "invited" ? "Never signed in" : timeAgo(person.lastSeenAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Battery</dt>
                  <dd className="mt-0.5"><BatteryMeter value={person.battery} /></dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">GPS accuracy</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1 font-bold">
                    <Crosshair className="size-3.5 text-muted-foreground" />
                    {person.accuracy ? `±${person.accuracy} m` : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Moving</dt>
                  <dd className="mt-0.5 font-bold capitalize">
                    {person.kind === "stale" ? "—" : person.kind === "vehicle" ? "Driving" : person.kind === "walk" ? "Walking" : "Still"}
                  </dd>
                </div>
                {person.email ? (
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">Email address</dt>
                    <dd className="mt-0.5 truncate font-bold">
                      <a href={`mailto:${person.email}`} className="text-primary hover:underline">{person.email}</a>
                    </dd>
                  </div>
                ) : null}
                {person.phone ? (
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">Phone number</dt>
                    <dd className="mt-0.5 truncate font-bold">
                      <a href={`tel:${person.phone}`} className="text-primary hover:underline">{person.phone}</a>
                    </dd>
                  </div>
                ) : null}
              </dl>
            </Panel>
            <Panel
              title="Last known location"
              description={hasPosition(person) ? `Updated ${timeAgo(person.lastSeenAt)}` : undefined}
              action={directionsUrl && (
                <a
                  href={directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Directions to ${person.name} in Google Maps (opens in a new tab)`}
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }), "rounded-lg")}
                >
                  <Navigation /> Directions
                </a>
              )}
            >
              {hasPosition(person) ? (
                <CrewMap crew={[person]} sites={sites} fitKey={person.id} className="h-[200px] w-full" />
              ) : (
                <p className="text-sm text-muted-foreground">No location yet — they have not checked in.</p>
              )}
            </Panel>
          </div>
        </StaggerItem>

        <StaggerItem className="grid gap-5 xl:grid-cols-[1fr_1fr_1fr]">
          <Panel title="Hours per day" description="This week">
            <BarCompare
              height={220}
              valueLabel="Worked"
              formatValue={v => `${v}h`}
              data={data.week.map(c => ({
                label: formatWeekday(c.day),
                full: formatDate(c.day),
                value: Math.round((c.workedMs / HOUR) * 10) / 10,
                color: c.late ? "var(--chart-3)" : "var(--chart-1)",
              }))}
            />
          </Panel>
          <Panel title="Assigned sites" action={<Button variant="ghost" size="sm" className="rounded-lg" onClick={() => assign.show(person.id)}>Edit</Button>}>
            {mySites.length === 0 ? (
              <p className="text-sm text-muted-foreground">Not assigned to any site yet.</p>
            ) : (
              <ul className="space-y-2">
                {mySites.map(s => (
                  <li key={s.id}>
                    <Link href={`/sites/${s.id}`} className="flex items-center gap-3 rounded-xl p-2.5 transition-colors hover:bg-muted">
                      <span className="flex size-9 items-center justify-center rounded-xl text-white" style={{ backgroundColor: s.color }}>
                        <Building2 className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold">{s.name}</div>
                        <div className="text-xs text-muted-foreground">{s.code}</div>
                      </div>
                      {s.id === currentSite?.id && <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-bold text-success">Working now</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Recent activity">
            {data.events.length ? (
              <div className="max-h-[260px] overflow-y-auto pr-1 scrollbar-thin">
                <ActivityFeed events={data.events} compact />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing yet.</p>
            )}
          </Panel>
        </StaggerItem>

        <StaggerItem>
          <Panel title="Check-ins" description="Last 15 days, newest first. Edit to correct a wrong or missing check-in or check-out.">
            {data.overlaps.size > 0 && (
              <div className="mb-3 flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-sm text-warning">
                <CopyX className="mt-0.5 size-4 shrink-0" />
                <span>
                  {data.overlaps.size} check-ins overlap each other. Their hours are merged and counted once everywhere; edit one of them to
                  remove the duplicate.
                </span>
              </div>
            )}
            {data.sessions.length ? (
              <div className="max-h-[360px] overflow-auto scrollbar-thin">
                <table className="w-full min-w-[620px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs font-semibold text-muted-foreground">
                      <th className="py-2 pr-3">Day</th>
                      <th className="py-2 pr-3">Site</th>
                      <th className="py-2 pr-3">In</th>
                      <th className="py-2 pr-3">Out</th>
                      <th className="py-2 pr-3 text-right">Time</th>
                      <th className="w-24 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.sessions.map(s => (
                      <tr key={s.id} className="border-b border-border/70 last:border-0">
                        <td className="py-2 pr-3 font-semibold whitespace-nowrap">
                          {formatDay(s.start)}
                          {s.editedAt != null && (
                            <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground uppercase">Corrected</span>
                          )}
                          {data.overlaps.has(s.id) && (
                            <span className="ml-2 rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-warning uppercase">Overlaps</span>
                          )}
                        </td>
                        <td className="py-2 pr-3">{sites.find(site => site.id === s.siteId)?.name ?? "—"}</td>
                        <td className="py-2 pr-3 tabular-nums">{formatTime(s.start)}</td>
                        <td className="py-2 pr-3 tabular-nums">
                          {s.end == null ? (
                            <span className="font-semibold text-success">On shift</span>
                          ) : s.endReason === "timeout" ? (
                            <span className="text-muted-foreground">~{formatTime(s.end)} · lost signal</span>
                          ) : (
                            formatTime(s.end)
                          )}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{formatHours((s.end ?? now) - s.start)}</td>
                        <td className="py-2 text-right">
                          <Button variant="ghost" size="sm" className="rounded-lg" onClick={() => setEditingSessionId(s.id)}>
                            <Pencil /> Edit
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No check-ins in the last 15 days.</p>
            )}
          </Panel>
        </StaggerItem>

        <StaggerItem>
          <Panel title={`Photos by ${person.name.split(" ")[0]}`} description={`${data.photos.length} geotagged captures`}>
            {data.photos.length ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                {data.photos.slice(0, 12).map((p, i) => (
                  <PhotoThumb key={p.id} photo={p} index={i} onOpen={ph => setOpenPhoto(ph.id)} className="aspect-[4/3]" />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No photos yet.</p>
            )}
          </Panel>
        </StaggerItem>
      </Stagger>

      <SessionEditDialog
        session={data.sessions.find(s => s.id === editingSessionId) ?? null}
        sites={sites}
        personName={person.name}
        now={now}
        onClose={() => setEditingSessionId(null)}
        onSave={async (changes, note) => {
          const session = data.sessions.find(s => s.id === editingSessionId);
          if (!session) return false;
          const saved = await attempt("Editing check-in/out", () => updateSession(session.id, changes, session.endReason), {
            targetType: "session",
            targetId: session.id,
            note,
            changes: describeChanges([
              { label: "check-in", before: formatDateTime(session.start), after: formatDateTime(changes.start) },
              { label: "check-out", before: session.end ? formatDateTime(session.end) : "", after: changes.end ? formatDateTime(changes.end) : "" },
              { label: "site", before: sites.find(s => s.id === session.siteId)?.name, after: sites.find(s => s.id === changes.siteId)?.name },
            ]),
          });
          if (saved) toast.success("Check-in corrected");
          return saved != null;
        }}
      />
      <DeleteRecordDialog
        open={confirmingDelete}
        title={`Delete ${person.name} permanently?`}
        confirmWord={person.name}
        busy={deleting}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={async () => {
          setDeleting(true);
          const done = await attempt("Deleting a crew member", () => deletePerson(person.id), { targetType: "person", targetId: person.id, note: person.name });
          setDeleting(false);
          if (!done) return;
          setConfirmingDelete(false);
          toast.success(`${person.name} deleted`);
          router.push("/crew");
        }}
      >
        <p>
          Removes their <b>login account</b>, <b>profile</b>, live position and every <b>photo</b> they took (file, thumbnail and record).
        </p>
        <p>Their check-in history, inventory entries and activity events stay for the records.</p>
      </DeleteRecordDialog>
      <EditCrewDialog person={person} open={editingProfile} onOpenChange={setEditingProfile} />
      <AssignSitesSheet key={assign.key} personId={assign.id} open={assign.open} onOpenChange={assign.setOpen} />
      <DeletableLightbox photos={data.photos.slice(0, 12)} openId={openPhoto} onClose={() => setOpenPhoto(null)} onChange={setOpenPhoto} />
    </>
  );
}
