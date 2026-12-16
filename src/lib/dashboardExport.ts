import type {
  ActivityEvent,
  AuditEntry,
  AdminView,
  CrewMember,
  InventoryEntry,
  InventoryUsageRecord,
  PresenceSession,
  Project,
  ProjectInventoryItem,
  Site,
  SiteInventoryAllocation,
} from "../types/domain.ts";
import { isSupervisorHighlighted } from "./projectInventory.ts";

export type ExportCell = string | number | boolean | null;
export interface ExportSheet {
  name: string;
  columns: string[];
  rows: ExportCell[][];
}
export interface ExportData {
  projects: Project[];
  sites: Site[];
  crew: CrewMember[];
  sessions: PresenceSession[];
  photos: import("../types/domain.ts").SitePhoto[];
  events: ActivityEvent[];
  inventory: InventoryEntry[];
  projectInventory: ProjectInventoryItem[];
  siteInventory: SiteInventoryAllocation[];
  inventoryUsage: InventoryUsageRecord[];
}
const date = (at?: number) =>
  at && Number.isFinite(at) ? new Date(at).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu", hour12: false }) : "";
const role = (value: string) => (value === "owner" ? "Admin" : value);
const review = (item: InventoryEntry | ProjectInventoryItem | SiteInventoryAllocation) => [
  isSupervisorHighlighted(item) ? "On-site update" : "Reviewed / no field update",
  item.supervisorUpdatedBy ?? "",
  date(item.supervisorUpdatedAt),
  item.supervisorUpdateSummary ?? "",
];
const reviewColumns = ["Update status", "Updated on site by", "Updated at (Nepal)", "Update summary"];

/** Exports a named page scope, with explicit history limits rather than an implied full backup. */
export function dashboardExport(
  path: string,
  data: ExportData,
  generatedAt = Date.now(),
): { title: string; sheets: ExportSheet[] } {
  const [page = "", id] = path.split("/").filter(Boolean);
  const project = page === "projects" && id ? data.projects.find((p) => p.id === id) : undefined;
  const site = page === "sites" && id ? data.sites.find((s) => s.id === id) : undefined;
  const person = page === "crew" && id ? data.crew.find((p) => p.id === id) : undefined;
  if (id && ["projects", "sites", "crew"].includes(page) && !project && !site && !person)
    throw new Error("This record is unavailable. Refresh and try again.");
  const scopedSites = project
    ? data.sites.filter((s) => s.projectId === project.id)
    : site
      ? [site]
      : person
        ? data.sites.filter((s) => person.siteIds.includes(s.id))
        : data.sites;
  const ids = new Set(scopedSites.map((s) => s.id));
  const scoped = Boolean(project || site || person);
  const siteName = (id: string) => data.sites.find((s) => s.id === id)?.name ?? id;
  const projectName = (id?: string) => data.projects.find((p) => p.id === id)?.name ?? id ?? "";
  const personName = (id?: string) => data.crew.find((p) => p.id === id)?.name ?? id ?? "";
  const crew = person ? [person] : scoped ? data.crew.filter((p) => p.siteIds.some((id) => ids.has(id))) : data.crew;
  const sessions = data.sessions.filter((s) => (person ? s.personId === person.id : !scoped || ids.has(s.siteId)));
  const allocations = data.siteInventory.filter((a) => !scoped || ids.has(a.siteId));
  const stockIds = new Set(allocations.map((a) => a.projectItemId));
  const stock = data.projectInventory.filter((i) =>
    project ? i.projectId === project.id : !scoped || stockIds.has(i.id),
  );
  const legacy = data.inventory.filter((i) => !scoped || ids.has(i.siteId));
  const usage = data.inventoryUsage.filter((u) => (person ? u.actorId === person.id : !scoped || ids.has(u.siteId)));
  const photos = data.photos.filter((p) => (person ? p.personId === person.id : !scoped || ids.has(p.siteId)));
  const events = data.events.filter((e) =>
    person ? e.personId === person.id : !scoped || Boolean(e.siteId && ids.has(e.siteId)),
  );
  const sheets: ExportSheet[] = [
    {
      name: "Projects",
      columns: ["ID", "Project", "Code", "Status", "Manager", "Started (Nepal)", "Sites"],
      rows: (project
        ? [project]
        : scoped
          ? data.projects.filter((p) => scopedSites.some((s) => s.projectId === p.id))
          : data.projects
      ).map((p) => [
        p.id,
        p.name,
        p.code,
        p.status,
        p.manager,
        date(p.startedAt),
        data.sites.filter((s) => s.projectId === p.id).length,
      ]),
    },
    {
      name: "Sites",
      columns: [
        "ID",
        "Site",
        "Code",
        "Project",
        "Status",
        "Manager",
        "Started (Nepal)",
        "Assigned people",
        "Highlighted field updates",
      ],
      rows: scopedSites.map((s) => [
        s.id,
        s.name,
        s.code,
        projectName(s.projectId),
        s.status,
        s.manager,
        date(s.startedAt),
        data.crew.filter((p) => p.siteIds.includes(s.id)).length,
        [...data.siteInventory, ...data.inventory].filter((i) => i.siteId === s.id && isSupervisorHighlighted(i))
          .length,
      ]),
    },
    {
      name: "Crew",
      columns: [
        "ID",
        "Name",
        "Job title",
        "Team",
        "App role",
        "Status",
        "Email",
        "Phone",
        "Assigned sites",
        "Checked-in site",
        "Inventory editing sites",
      ],
      rows: crew.map((p) => [
        p.id,
        p.name,
        p.jobTitle,
        p.team,
        role(p.appRole),
        p.status,
        p.email,
        p.phone,
        p.siteIds.map(siteName).join(", "),
        p.currentSiteId ? siteName(p.currentSiteId) : "",
        (p.appRole === "worker" ? (p.inventoryEditSiteIds ?? []) : p.siteIds).map(siteName).join(", "),
      ]),
    },
    {
      name: "Project stock",
      columns: ["ID", "Project", "Item", "Unit", "Total", "Allocated", "Unallocated", "Used", ...reviewColumns],
      rows: stock.map((i) => [
        i.id,
        projectName(i.projectId),
        i.name,
        i.unit,
        i.quantity,
        i.allocatedQuantity,
        i.quantity - i.allocatedQuantity,
        i.usedQuantity,
        ...review(i),
      ]),
    },
    {
      name: "Site allocations",
      columns: ["ID", "Project", "Site", "Item", "Unit", "Allocated", "Used", "Remaining", ...reviewColumns],
      rows: allocations.map((i) => [
        i.id,
        projectName(i.projectId),
        siteName(i.siteId),
        i.name,
        i.unit,
        i.quantity,
        i.usedQuantity,
        i.quantity - i.usedQuantity,
        ...review(i),
      ]),
    },
    {
      name: "Site deliveries",
      columns: [
        "ID",
        "Site",
        "Item",
        "Unit",
        "Received",
        "Used",
        "Remaining",
        "Received at (Nepal)",
        "Note",
        ...reviewColumns,
      ],
      rows: legacy.map((i) => [
        i.id,
        siteName(i.siteId),
        i.name,
        i.unit,
        i.quantity,
        i.usedQuantity,
        i.quantity - i.usedQuantity,
        date(i.receivedAt),
        i.note ?? "",
        ...review(i),
      ]),
    },
    {
      name: "Usage",
      columns: [
        "ID",
        "Site",
        "Project",
        "Item",
        "Unit",
        "Quantity used",
        "By",
        "Role",
        "At (Nepal)",
        "Note",
        "Proof photo IDs",
      ],
      rows: usage.map((u) => [
        u.id,
        siteName(u.siteId),
        projectName(u.projectId),
        u.name,
        u.unit,
        u.quantity,
        u.actorName,
        role(u.actorRole),
        date(u.at),
        u.note ?? "",
        u.proofPhotoIds.join(", "),
      ]),
    },
    {
      name: "Attendance",
      columns: [
        "ID",
        "Person",
        "Site",
        "Start (Nepal)",
        "End (Nepal)",
        "End reason",
        "Hours",
        "Admin corrected at (Nepal)",
      ],
      rows: sessions.map((s) => [
        s.id,
        personName(s.personId),
        siteName(s.siteId),
        date(s.start),
        date(s.end),
        s.endReason ?? "Open",
        Math.round((Math.max(0, (s.end ?? generatedAt) - s.start) / 3600000) * 100) / 100,
        date(s.editedAt),
      ]),
    },
    {
      name: "Photos",
      columns: ["ID", "Person", "Site", "Type", "Taken (Nepal)", "Note", "Latitude", "Longitude", "Photo URL"],
      rows: photos.map((p) => [
        p.id,
        personName(p.personId),
        siteName(p.siteId),
        p.mediaType,
        date(p.takenAt),
        p.note ?? "",
        p.lat,
        p.lng,
        p.fullUrl,
      ]),
    },
    {
      name: "Activity",
      columns: ["ID", "Type", "Person", "Site", "At (Nepal)", "Description"],
      rows: events.map((e) => [
        e.id,
        e.kind,
        personName(e.personId),
        e.siteId ? siteName(e.siteId) : "",
        date(e.occurredAt ?? e.at),
        e.text,
      ]),
    },
  ];
  const selections: Record<string, string[]> = {
    projects: [
      "Projects",
      "Sites",
      "Crew",
      "Project stock",
      "Site allocations",
      "Site deliveries",
      "Usage",
      "Attendance",
      "Photos",
      "Activity",
    ],
    sites: ["Sites", "Crew", "Site allocations", "Site deliveries", "Usage", "Attendance", "Photos", "Activity"],
    crew: ["Crew", "Sites", "Attendance", "Usage", "Photos", "Activity"],
    inventory: ["Project stock", "Site allocations", "Site deliveries", "Usage"],
    attendance: ["Attendance", "Crew", "Sites"],
    photos: ["Photos"],
    activity: ["Activity"],
    map: ["Crew", "Sites"],
    admins: ["Crew"],
  };
  const title = project?.name ?? site?.name ?? person?.name ?? (page || "Overview");
  const selected = selections[page];
  const output = selected ? sheets.filter((s) => selected.includes(s.name)) : sheets;
  output.unshift({
    name: "Export info",
    columns: ["Setting", "Value"],
    rows: [
      ["Scope", title],
      ["Page", path],
      ["Generated (Nepal)", date(generatedAt)],
      ["Filters", "All loaded records in this page scope. Search, table filters and pagination are not applied."],
      [
        "History limits",
        "Dashboard snapshot: attendance uses its loaded history window; recent photos, activity, deliveries and usage may be capped. This is not a complete historical backup.",
      ],
      ["Time zone", "Asia/Kathmandu (Nepal)"],
    ],
  });
  return { title, sheets: output };
}

export function auditExport(entries: AuditEntry[], views: AdminView[]): ExportSheet[] {
  return [
    {
      name: "Audit log",
      columns: ["ID", "Actor", "Action", "Kind", "Target type", "Target ID", "Changes", "Note", "Reason", "At (Nepal)"],
      rows: entries.map((e) => [
        e.id,
        e.actorName,
        e.action,
        e.kind ?? "change",
        e.targetType ?? "",
        e.targetId ?? "",
        e.changes ?? "",
        e.note ?? "",
        e.reason ?? "",
        date(e.at),
      ]),
    },
    {
      name: "Page views",
      columns: ["ID", "Actor", "Path", "Page", "Kind", "At (Nepal)"],
      rows: views.map((v) => [v.id, v.actorName, v.path, v.title, v.kind, date(v.at)]),
    },
  ];
}
