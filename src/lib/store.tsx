"use client";

import { collection, doc, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { onValue, ref } from "firebase/database";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import * as admin from "./admin";
import type { AuditFields } from "./admin";
import { failureReason, wasRefused } from "./auditLog";
import { firebase } from "./firebase";
import { toInventory } from "./inventory";
import { deriveCrew, settleSessions, toEvent, toPhoto, toProject, toSite } from "./live";
import { toInventoryUsageRecord, toProjectInventoryItem, toSiteInventoryAllocation } from "./projectInventory";
import { DAY, dayStart } from "./time";

import type {
  ActivityEvent,
  AdminView,
  AuditEntry,
  CrewMember,
  InventoryEntry,
  InventoryUsageRecord,
  PersonDoc,
  PositionDoc,
  PresenceSession,
  Project,
  ProjectInventoryItem,
  Site,
  SiteInventoryAllocation,
  SitePhoto,
} from "@/types/domain";

/** How far back attendance and hours look. */
const SESSION_DAYS = 15;
/** The newest this many photos / events are loaded; older ones aren't shown. */
const PHOTO_LIMIT = 300;
const EVENT_LIMIT = 300;
export const AUDIT_LIMIT = 500;
/** ponytail: newest 2000 inventory entries; page or aggregate server-side once a project logs more. */
const INVENTORY_LIMIT = 2000;
/** Statuses go stale as time passes with no new data, so they are re-derived this often. */
const TICK_MS = 30_000;
/** The mobile app's old single-site document; it has a location and isn't a project. */
const LEGACY_SITE_ID = "default";

/**
 * Live data from Firebase: one listener per collection, derived into what the
 * views read. Mounted only after the owner is signed in, so nothing is
 * subscribed (and nothing is readable) before that.
 */
interface LiveStore {
  /** False until the roster, positions and sites have first arrived. */
  ready: boolean;
  /** The current time, refreshed every TICK_MS; views read it instead of calling Date.now() while rendering. */
  now: number;
  /** Set when a listener fails (for instance rules not deployed), so the UI can say so. */
  error: string | null;
  sites: Site[];
  projects: Project[];
  /** Everyone with a profile, admins included (for names, the Admins page, lookups). */
  crew: CrewMember[];
  /** The working crew: `crew` minus admin accounts. Every headcount and "on the roster" number uses this. */
  roster: CrewMember[];
  events: ActivityEvent[];
  photos: SitePhoto[];
  sessions: PresenceSession[];
  inventory: InventoryEntry[];
  projectInventory: ProjectInventoryItem[];
  siteInventory: SiteInventoryAllocation[];
  inventoryUsage: InventoryUsageRecord[];
  createProject: typeof admin.createProject;
  addProjectStock: typeof admin.addProjectStock;
  updateProjectStock: typeof admin.updateProjectStock;
  deleteProjectStock: typeof admin.deleteProjectStock;
  allocateProjectStock: typeof admin.allocateProjectStock;
  updateSiteAllocation: typeof admin.updateSiteAllocation;
  deleteSiteAllocation: typeof admin.deleteSiteAllocation;
  recordInventoryUsage: typeof admin.recordInventoryUsage;
  markInventoryReviewed: typeof admin.markInventoryReviewed;
  createSite: typeof admin.createSite;
  setSiteStatus: typeof admin.setSiteStatus;
  setProjectStatus: typeof admin.setProjectStatus;
  setSiteProject: typeof admin.setSiteProject;
  setSiteCrew: typeof admin.setSiteCrew;
  setInventoryEditAccess: typeof admin.setInventoryEditAccess;
  setPersonSites: typeof admin.setPersonSites;
  setCrewActive: typeof admin.setCrewActive;
  updatePersonDetails: typeof admin.updatePersonDetails;
  inviteCrew: typeof admin.inviteCrew;
  resendInvite: typeof admin.resendInvite;
  deletePhotos: typeof admin.deletePhotos;
  deletePerson: typeof admin.deletePerson;
  deleteSite: typeof admin.deleteSite;
  deleteProject: typeof admin.deleteProject;
  addInventoryEntry: typeof admin.addInventoryEntry;
  updateInventoryEntry: typeof admin.updateInventoryEntry;
  deleteInventoryEntry: typeof admin.deleteInventoryEntry;
  setAppRole: typeof admin.setAppRole;
  updateSession: typeof admin.updateSession;
}

const LiveStoreContext = createContext<LiveStore | null>(null);

export function LiveStoreProvider({ children }: { children: ReactNode }) {
  const [people, setPeople] = useState<PersonDoc[] | null>(null);
  const [positions, setPositions] = useState<Record<string, PositionDoc> | null>(null);
  const [sites, setSites] = useState<Site[] | null>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [rawSessions, setRawSessions] = useState<PresenceSession[]>([]);
  const [recentPhotos, setRecentPhotos] = useState<SitePhoto[]>([]);
  const [inventoryProofPhotos, setInventoryProofPhotos] = useState<SitePhoto[]>([]);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [inventory, setInventory] = useState<InventoryEntry[]>([]);
  const [projectInventory, setProjectInventory] = useState<ProjectInventoryItem[]>([]);
  const [siteInventory, setSiteInventory] = useState<SiteInventoryAllocation[]>([]);
  const [inventoryUsage, setInventoryUsage] = useState<InventoryUsageRecord[]>([]);
  const photos = useMemo(() => {
    const proofIds = new Set(inventoryUsage.flatMap(usage => usage.proofPhotoIds));
    const byId = new Map(inventoryProofPhotos.filter(photo => proofIds.has(photo.id)).map(photo => [photo.id, photo]));
    recentPhotos.forEach(photo => byId.set(photo.id, photo));
    return [...byId.values()].sort((a, b) => b.takenAt - a.takenAt);
  }, [recentPhotos, inventoryProofPhotos, inventoryUsage]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const { db, rtdb } = firebase();
    const fail = (what: string) => (e: Error) => {
      console.warn(`[live] ${what} listener failed —`, e);
      setError(`Couldn't load ${what}: ${e.message}`);
    };
    // Rounded to the start of the day: the query text is then identical all day, so the saved copy
    // can resume it. A cutoff of "now" would be a different query on every load and re-read everything.
    const since = dayStart(Date.now()) - SESSION_DAYS * DAY;

    const unsubscribers = [
      onSnapshot(
        collection(db, "people"),
        snap => setPeople(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<PersonDoc, "id">) }))),
        fail("crew")
      ),
      onValue(
        ref(rtdb, "positions"),
        snap => setPositions((snap.val() as Record<string, PositionDoc>) ?? {}),
        fail("live positions")
      ),
      onSnapshot(
        collection(db, "sites"),
        snap =>
          setSites(
            snap.docs.filter(d => d.id !== LEGACY_SITE_ID).map(d => toSite(d.id, d.data(), Date.now()))
          ),
        fail("sites")
      ),
      onSnapshot(collection(db, "projects"), snap => setProjects(snap.docs.map(d => toProject(d.id, d.data(), Date.now()))), fail("projects")),
      onSnapshot(
        query(collection(db, "sessions"), where("start", ">=", since), orderBy("start", "desc")),
        snap =>
          setRawSessions(
            snap.docs.map(d => {
              const data = d.data() as Omit<PresenceSession, "id">;
              return { id: d.id, ...data };
            })
          ),
        fail("check-in sessions")
      ),
      onSnapshot(
        query(collection(db, "photos"), orderBy("takenAt", "desc"), limit(PHOTO_LIMIT)),
        snap => setRecentPhotos(snap.docs.map(d => toPhoto(d.id, d.data()))),
        fail("photos")
      ),
      onSnapshot(
        query(collection(db, "events"), orderBy("at", "desc"), limit(EVENT_LIMIT)),
        snap => setEvents(snap.docs.map(d => toEvent(d.id, d.data(), Date.now()))),
        fail("activity")
      ),
      onSnapshot(
        query(collection(db, "inventory"), orderBy("receivedAt", "desc"), limit(INVENTORY_LIMIT)),
        snap => setInventory(snap.docs.map(d => toInventory(d.id, d.data()))),
        fail("inventory")
      ),
      onSnapshot(collection(db, "projectInventory"), snap => setProjectInventory(snap.docs.map(d => toProjectInventoryItem(d.id, d.data()))), fail("project inventory")),
      onSnapshot(collection(db, "siteInventory"), snap => setSiteInventory(snap.docs.map(d => toSiteInventoryAllocation(d.id, d.data()))), fail("site inventory")),
      onSnapshot(query(collection(db, "inventoryUsage"), orderBy("at", "desc"), limit(INVENTORY_LIMIT)), snap => setInventoryUsage(snap.docs.map(d => toInventoryUsageRecord(d.id, d.data()))), fail("inventory usage")),
    ];
    return () => unsubscribers.forEach(unsubscribe => unsubscribe());
  }, []);

  // Usage proofs must remain visible even after they leave the recent gallery window.
  const missingProofKey = useMemo(() => {
    const recent = new Set(recentPhotos.map(photo => photo.id));
    return [...new Set(inventoryUsage.flatMap(usage => usage.proofPhotoIds))].filter(id => !recent.has(id)).sort().join(',');
  }, [recentPhotos, inventoryUsage]);
  useEffect(() => {
    const resolved = new Map<string, SitePhoto>();
    if (!missingProofKey) return;
    const stops = missingProofKey.split(',').map(id => onSnapshot(doc(firebase().db, "photos", id), snap => {
      if (snap.exists()) resolved.set(id, toPhoto(id, snap.data()));
      else resolved.delete(id);
      setInventoryProofPhotos([...resolved.values()]);
    }, () => { resolved.delete(id); setInventoryProofPhotos([...resolved.values()]); }));
    return () => stops.forEach(stop => stop());
  }, [missingProofKey]);

  const crew = useMemo(() => deriveCrew(people ?? [], positions ?? {}, now), [people, positions, now]);
  const roster = useMemo(() => crew.filter(c => c.appRole === "worker" || c.appRole === "supervisor"), [crew]);
  useEffect(() => {
    const myUid = firebase().auth.currentUser?.uid;
    currentActorName = people?.find(p => p.id === myUid)?.name ?? "";
  }, [people]);
  const sessions = useMemo(() => settleSessions(rawSessions, positions ?? {}, now), [rawSessions, positions, now]);

  const value = useMemo<LiveStore>(
    () => ({
      ready: people != null && positions != null && sites != null && projects != null,
      now,
      error,
      sites: sites ?? [],
      projects: projects ?? [],
      crew,
      roster,
      events,
      photos,
      sessions,
      inventory,
      projectInventory,
      siteInventory,
      inventoryUsage,
      ...ACTIONS,
    }),
    [people, positions, sites, projects, now, error, crew, roster, events, photos, sessions, inventory, projectInventory, siteInventory, inventoryUsage]
  );

  return <LiveStoreContext.Provider value={value}>{children}</LiveStoreContext.Provider>;
}

const ACTIONS = {
  createProject: admin.createProject,
  addProjectStock: admin.addProjectStock,
  updateProjectStock: admin.updateProjectStock,
  deleteProjectStock: admin.deleteProjectStock,
  allocateProjectStock: admin.allocateProjectStock,
  updateSiteAllocation: admin.updateSiteAllocation,
  deleteSiteAllocation: admin.deleteSiteAllocation,
  recordInventoryUsage: admin.recordInventoryUsage,
  markInventoryReviewed: admin.markInventoryReviewed,
  createSite: admin.createSite,
  setSiteStatus: admin.setSiteStatus,
  setProjectStatus: admin.setProjectStatus,
  setSiteProject: admin.setSiteProject,
  setSiteCrew: admin.setSiteCrew,
  setInventoryEditAccess: admin.setInventoryEditAccess,
  setPersonSites: admin.setPersonSites,
  setCrewActive: admin.setCrewActive,
  updatePersonDetails: admin.updatePersonDetails,
  inviteCrew: admin.inviteCrew,
  resendInvite: admin.resendInvite,
  deletePhotos: admin.deletePhotos,
  deletePerson: admin.deletePerson,
  deleteSite: admin.deleteSite,
  deleteProject: admin.deleteProject,
  addInventoryEntry: admin.addInventoryEntry,
  updateInventoryEntry: admin.updateInventoryEntry,
  deleteInventoryEntry: admin.deleteInventoryEntry,
  setAppRole: admin.setAppRole,
  updateSession: admin.updateSession,
};

/** Newest admin actions, live. Superadmin only: mount it nowhere an owner can reach (the read is denied). */
export function useAdminAudit(): { entries: AuditEntry[] | null; error: string | null } {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () =>
      onSnapshot(
        query(collection(firebase().db, "adminAudit"), orderBy("at", "desc"), limit(AUDIT_LIMIT)),
        snap => setEntries(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<AuditEntry, "id">) }))),
        e => setError(e.message)
      ),
    []
  );
  return { entries, error };
}

/** Newest page views, live. Superadmin only. Listens only while `enabled`, so the big log isn't read unless someone is looking at it. */
export const VIEWS_LIMIT = 1000;
export function useAdminViews(enabled: boolean): { entries: AdminView[] | null; error: string | null } {
  const [entries, setEntries] = useState<AdminView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(
      query(collection(firebase().db, "adminViews"), orderBy("at", "desc"), limit(VIEWS_LIMIT)),
      snap => setEntries(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<AdminView, "id">) }))),
      e => setError(e.message)
    );
  }, [enabled]);
  return { entries, error };
}

export function useLiveStore(): LiveStore {
  const store = useContext(LiveStoreContext);
  if (!store) throw new Error("useLiveStore must be used inside LiveStoreProvider");
  return store;
}

export function useNow(): number {
  return useLiveStore().now;
}

/**
 * Runs an admin action and reports a failure as a toast. Resolves with `{ value }`, or null when it failed.
 * Every successful action is also written to the superadmin-only audit trail (adminAudit), so all
 * admin edits are attributable without each action logging itself. Pass `audit` to say what was
 * touched and to attach the admin's note; as a function of the result it can also reword the line.
 */
export async function attempt<T>(
  label: string,
  work: () => Promise<T>,
  audit: AuditDetails | ((value: T) => AuditDetails) = {}
): Promise<{ value: T } | null> {
  try {
    const value = await work();
    // A function lets the audit line describe the outcome (e.g. how many records a cleanup deleted).
    const details = typeof audit === "function" ? audit(value) : audit;
    const { label: relabel, ...rest } = details; // `label` is for the line only; the audit rules accept no extra keys
    void admin.logAdminAction(relabel ?? label, { kind: "change", ...rest }, actorName());
    return { value };
  } catch (e) {
    console.warn(`[admin] ${label} failed —`, e);
    toast.error(`${label} failed`, { description: e instanceof Error ? e.message : "Something went wrong." });
    // A failed or refused action is logged too, with what was attempted and why it didn't happen.
    const attempted: AuditFields = {};
    if (typeof audit !== "function") {
      const { targetType, targetId, note, changes } = audit;
      Object.assign(attempted, { targetType, targetId, note, changes });
    }
    void admin.logAdminAction(
      label,
      { ...attempted, kind: "failed", reason: `${wasRefused(e) ? "Refused: " : ""}${failureReason(e)}` },
      actorName()
    );
    return null;
  }
}

/** Logs something that isn't a write (an export, a download) as the signed-in admin. Never throws. */
export function logAction(action: string, details: AuditFields = {}) {
  void admin.logAdminAction(action, details, actorName());
}

export interface AuditDetails extends AuditFields {
  /** Replaces the action's label in the audit line (used when the outcome is only known afterwards). */
  label?: string;
}

/** The signed-in admin's profile name, kept current by LiveStoreProvider for the audit trail. */
let currentActorName = "";
const actorName = () => currentActorName;

/** Convenience lookups. */
export function useLookups() {
  const { sites, crew } = useLiveStore();
  return useMemo(() => {
    const siteById = new Map(sites.map(s => [s.id, s]));
    const personById = new Map(crew.map(c => [c.id, c]));
    return { siteById, personById };
  }, [sites, crew]);
}
