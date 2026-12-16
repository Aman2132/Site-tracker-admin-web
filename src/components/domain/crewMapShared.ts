import { formatDateTime, timeAgo } from "@/lib/format";

import type { AttendanceMapPoint, CrewMember, PresenceStatus, Site, SitePhoto } from "@/types/domain";

/** What every map implementation takes. */
export interface CrewMapProps {
  crew: CrewMember[];
  sites: Site[];
  photos?: SitePhoto[];
  attendancePoints?: AttendanceMapPoint[];
  focusAttendanceId?: string | null;
  onSelectPhoto?: (photo: SitePhoto) => void;
  /** The map frames the pins once per key (so a new site filter re-frames it), then leaves the view alone. */
  fitKey: string;
  /** Flies to and opens this person's pin. */
  focusId?: string | null;
  className?: string;
}

export type Located = CrewMember & { lat: number; lng: number };

export const hasPosition = (person: CrewMember): person is Located => person.lat != null && person.lng != null;

export function crewDirectionsUrl({ lat, lng }: Pick<CrewMember, "lat" | "lng">): string | null {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  const params = new URLSearchParams({ api: "1", destination: `${lat},${lng}` });
  return `https://www.google.com/maps/dir/?${params}`;
}

/** Shown before any position arrives (centre of the region). */
export const START_CENTER = { lat: 22.5, lng: 79 };
export const START_ZOOM = 5;
export const MAX_FIT_ZOOM = 17;
export const FIT_PADDING_PX = 48;
const PIN_SIZE_PX = 34;
/** Dark text for the white popup box, whatever the dashboard theme is. */
const POPUP_TEXT = "#1a1f36";

export const ATTENDANCE_PIN_SIZE = 34;

export function attendancePinElement(point: AttendanceMapPoint): HTMLElement {
  const element = document.createElement("div");
  element.textContent = point.kind === "checkin" ? "IN" : "OUT";
  element.title = `${point.kind === "checkin" ? "Check-in" : "Check-out"} · ${formatDateTime(point.at)}`;
  Object.assign(element.style, {
    width: `${ATTENDANCE_PIN_SIZE}px`, height: `${ATTENDANCE_PIN_SIZE}px`,
    borderRadius: "50%", border: "2px solid white", color: "white",
    backgroundColor: point.kind === "checkin" ? "#059669" : "#ea580c",
    display: "flex", alignItems: "center", justifyContent: "center",
    font: "700 10px system-ui", boxShadow: "0 2px 8px rgba(0,0,0,.3)", boxSizing: "border-box",
  });
  return element;
}

/** DOM equivalent of the shared site label for map-provider popups. Lucide Building2 geometry (ISC). */
function siteLabelElement(name: string): HTMLElement {
  const label = document.createElement("span");
  label.dataset.entityKind = "site";
  Object.assign(label.style, { display: "inline-flex", alignItems: "center", gap: "6px" });
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [key, value] of Object.entries({ viewBox: "0 0 24 24", width: "14", height: "14", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" })) svg.setAttribute(key, value);
  svg.style.flexShrink = "0";
  for (const d of ["M10 12h4", "M10 8h4", "M14 21v-3a2 2 0 0 0-4 0v3", "M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2", "M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"]) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d); svg.appendChild(path);
  }
  const text = document.createElement("span"); text.textContent = name;
  label.append(svg, text);
  return label;
}

export function attendancePopup(point: AttendanceMapPoint, sites: Site[]): HTMLElement {
  const root = document.createElement("div");
  Object.assign(root.style, { color: POPUP_TEXT, fontSize: "13px", lineHeight: "1.5" });
  const lines = [point.kind === "checkin" ? "Checked in" : "Checked out", formatDateTime(point.at),
    sites.find(site => site.id === point.siteId)?.name ?? "Unknown site",
    `GPS ±${Math.round(point.accuracy)} m`, `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}`];
  for (const [index, text] of lines.entries()) {
    const line = document.createElement("div");
    if (index === 2) line.appendChild(siteLabelElement(text));
    else line.textContent = text;
    root.appendChild(line);
  }
  return root;
}

/** Ring colour per presence status; the fill is the person's own colour, as on the mobile app's map. */
const RING: Record<PresenceStatus, string> = {
  online: "#0f9d58",
  idle: "#e2670f",
  offline: "#9aa0b0",
  invited: "#9aa0b0",
  deactivated: "#9aa0b0",
};

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

const safeColor = (color: string) => (/^#[0-9a-fA-F]{3,8}$/.test(color) ? color : "#1c4ff0");

/** The round pin for one person. Built from DOM nodes with textContent, never innerHTML: names are user-entered. */
export function pinElement(person: CrewMember): HTMLElement {
  const el = document.createElement("div");
  Object.assign(el.style, {
    width: `${PIN_SIZE_PX}px`,
    height: `${PIN_SIZE_PX}px`,
    borderRadius: "50%",
    background: safeColor(person.color),
    border: `3px solid ${RING[person.status]}`,
    color: "#fff",
    font: "700 11px system-ui",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 2px 8px rgba(0,0,0,.35)",
    opacity: person.status === "online" ? "1" : "0.75",
    boxSizing: "border-box",
  });
  el.textContent = initialsOf(person.name);
  return el;
}

/** The names of the sites a pin's popup should list: where they're checked in, else where they're assigned. */
export function siteNamesFor(person: CrewMember, sites: Site[]): string[] {
  const ids = person.currentSiteId ? [person.currentSiteId] : person.siteIds;
  return ids.map(id => sites.find(s => s.id === id)?.name).filter((name): name is string => !!name);
}

/**
 * Popup content, also built from DOM nodes. Both map libraries draw it on a white
 * box, so the text colour is set here: left to inherit, it would be the
 * dashboard's light text in dark mode and vanish on the white.
 */
export function popupFor(person: CrewMember, siteNames: string[]): HTMLElement {
  const root = document.createElement("div");
  Object.assign(root.style, { color: POPUP_TEXT, fontSize: "13px", lineHeight: "1.45", minWidth: "150px" });
  const line = (text: string, bold = false) => {
    const el = document.createElement("div");
    if (bold) el.style.fontWeight = "700";
    el.textContent = text;
    root.appendChild(el);
  };
  line(person.name, true);
  line(`${person.jobTitle} · ${person.status}`);
  if (person.email) line(person.email);
  if (person.phone) line(person.phone);
  for (const name of siteNames) { const row = document.createElement("div"); row.appendChild(siteLabelElement(name)); root.appendChild(row); }
  line(`Updated ${timeAgo(person.lastSeenAt)}`);
  if (person.accuracy != null) line(`GPS ±${Math.round(person.accuracy)} m`);
  const directionsUrl = crewDirectionsUrl(person);
  if (directionsUrl) {
    const directions = document.createElement("a");
    directions.href = directionsUrl;
    directions.target = "_blank";
    directions.rel = "noopener noreferrer";
    directions.className = "mt-2 inline-flex min-h-8 items-center rounded-lg border border-slate-300 px-3 font-semibold hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600";
    directions.style.color = POPUP_TEXT;
    directions.textContent = "Directions";
    directions.setAttribute("aria-label", `Directions to ${person.name} in Google Maps (opens in a new tab)`);
    root.appendChild(directions);
  }
  return root;
}

/** Circular photo thumbnail pin element for interactive maps. */
export function photoPinElement(photo: SitePhoto): HTMLElement {
  const root = document.createElement("div");
  Object.assign(root.style, {
    width: "36px",
    height: "44px",
    position: "relative",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    cursor: "pointer",
  });

  const circle = document.createElement("div");
  Object.assign(circle.style, {
    width: "36px",
    height: "36px",
    borderRadius: "50%",
    border: "2.5px solid #ffffff",
    boxShadow: "0 3px 10px rgba(0,0,0,0.38)",
    overflow: "hidden",
    background: "#111",
    position: "relative",
    zIndex: "2",
  });

  const img = document.createElement("img");
  img.src = photo.thumbUrl;
  img.alt = photo.task || "Site photo";
  Object.assign(img.style, {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  });
  circle.appendChild(img);
  root.appendChild(circle);

  const tip = document.createElement("div");
  Object.assign(tip.style, {
    width: "8px",
    height: "8px",
    background: "#ffffff",
    transform: "rotate(45deg)",
    marginTop: "-5px",
    boxShadow: "1px 1px 3px rgba(0,0,0,0.3)",
    zIndex: "1",
  });
  root.appendChild(tip);

  return root;
}

