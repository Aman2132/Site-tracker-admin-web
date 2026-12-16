# Site Tracker Admin Dashboard — Documentation

> **Last verified:** 2026-11-04, against the working tree on branch `develop`
> (HEAD `857088f` **plus uncommitted Projects/inventory work**, see §14).
> **Scope:** this repo only (the Next.js web console). The phone app has its own
> `DOCUMENTATION.md` in the `Site-tracker` repo. The two share one Firebase
> project, so §12 ("Contract with the Android app") matters to both.
>
> **Keeping this file true:** see §16. Short version: any change to code, config,
> Firestore/RTDB schema, env vars, routes or UI behaviour should come with an
> edit here, and `PROJECT_CONTEXT.md` gets a changelog line.

---

## 1. What this is

A web console for the **Site Tracker** construction-crew app. Owners ("admins")
and the superadmin sign in and manage, live:

- **Sites and projects** (create, set status, assign crew), project stock allocation.
- **Crew** (invite by email, assign sites, deactivate, grant admin).
- **Live map** of where everyone last reported from.
- **Photos** (geotagged, per site/person) with permanent deletion.
- **Attendance** (check-in sessions → hours, timelines, CSV timesheet) with corrections.
- **Inventory** (what crew received at sites) and project-level stock.
- **Activity feed**, **audit log** and **page-view log** (superadmin).
- **Storage** meters, bulk **cleanup** and full **reset** (superadmin).

There is **no backend of its own**. The browser talks to Firebase directly
(rules enforce permissions). Only a handful of operations the browser cannot be
trusted with (deleting files, deleting login accounts, bulk wipes) go through
Next.js route handlers on the server.

## 2. Tech stack

| Concern | Choice |
|---|---|
| Framework | **Next.js 16.4.6** (App Router, React **19.2.8**, TypeScript 5). Read `node_modules/next/dist/docs/` before writing framework-level code. |
| Styling/UI | Tailwind CSS 4, shadcn (`base-nova` style, `@base-ui/react`), `lucide-react`, `motion` (animations), `sonner` (toasts), `cmdk` (command palette), `recharts` (charts), `react-day-picker`, `next-themes` (light/dark). |
| Fonts | Plus Jakarta Sans (same as the phone app) + Geist Mono. |
| Backend access (browser) | `firebase` v12: Auth, Firestore (with persistent IndexedDB cache), Realtime Database. |
| Backend access (server) | `firebase-admin` v14 (service account), `jose` (verifies dashboard Firebase ID tokens), Firestore REST with the caller's token, R2 S3 API, and Supabase Storage REST during the transition. |
| Maps | Google Maps JS API (advanced markers) when a key is set and accepted; **Leaflet + OpenStreetMap** as automatic fallback. |
| Photo files | Cloudflare R2 for new uploads, with Supabase's public `Photos` bucket supported for older records and Android builds. Credentials stay on the server. |
| Time zone | **Nepal Time, fixed UTC+5:45** for every date shown/bucketed (`src/lib/time.ts`). |
| Tests | `node --test` over two pure modules (`live.test.ts`, `reset.test.ts`) — 49 tests. |

## 3. Running it

```bash
npm install
npm run dev      # http://localhost:3000
npm run build && npm start   # needs a Node server, NOT a static export
npm run lint
npm test
npx tsc --noEmit
```

**Node version:** `npm test` runs `.ts` files directly, which needs Node's
TypeScript stripping — **Node ≥ 22.18 / 23.6+**. On Node 22.14 it fails with
`ERR_UNKNOWN_FILE_EXTENSION`; `node --experimental-strip-types --test
src/lib/live.test.ts src/lib/reset.test.ts` works (49/49 pass as of the verified date).

### Environment variables

Put them in `.env.local` (README) — a plain `.env` also loads. All are gitignored via `.env*`.
**Never print or commit values.**

| Variable | Used by | Required for |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_MESSAGING_SENDER_ID`, `_APP_ID`, `_DATABASE_URL` | browser + server (`firebase.ts`, `serverAuth.ts`) | everything (same project as the phone app). Without API key + project id the app shows the signed-out screen. |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | `GoogleCrewMap`, `googleMaps.ts` | Google map (else Leaflet fallback) |
| `NEXT_PUBLIC_GOOGLE_MAP_ID` | `GoogleCrewMap` | optional; defaults to Google's `DEMO_MAP_ID` |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (key is **server only**) | Legacy photo storage | Reads, usage, and deletion for Supabase records during rollout. |
| `R2_ENDPOINT`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (**server only**) | R2 S3 access | A bucket-scoped Object Read & Write key for signing uploads, listing, and deleting objects. |
| `R2_PUBLIC_BASE_URL` | Photo URL generation and resolution | HTTPS delivery origin that matches the migrated links. Use the S3 API endpoint for `R2_ENDPOINT`. |
| `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, `FIREBASE_ADMIN_PRIVATE_KEY` (**server only**) | `firebaseAdmin.ts` | Authorizing and finalizing Android uploads, deleting accounts/sites, and reset. The private key can use literal `\n` on one quoted line. |

Configure the R2 and Firebase Admin variables for the corresponding Firebase project in Vercel before deploying the upload route.
Keep the legacy Supabase credentials until the older Android builds have stopped uploading there and their remaining photos are migrated.

### R2 rollout

1. Deploy the dashboard before releasing the updated Android app. The mobile release defaults to the production dashboard origin
   and may use `EXPO_PUBLIC_PHOTO_UPLOAD_API_URL` for another HTTPS deployment. The phone needs only that origin and its Firebase session.
2. Preserve the bucket's browser `GET` CORS rule for the dashboard origin so full-size downloads and ZIP exports keep working.
   The native Android client sends its signed `PUT` requests directly to R2.
3. Verify a test photo and thumbnail from upload through download and deletion. Test an interrupted upload and confirm it yields one Firestore record.
   Verify a legacy Supabase photo separately before using bulk photo tools.
4. Reconcile late uploads from older phones before retiring Supabase. Keep the original migration journal and backup copies separate from automatic cleanup.

## 4. Architecture

### 4.1 Provider tree (every dashboard page)

`src/app/layout.tsx` → theme, tooltips, toaster. Pages under `src/app/(dashboard)`
render inside `AppShell`:

```mermaid
flowchart TD
    A["AuthProvider<br/>Firebase Auth state + profile check"] --> B["AuthGate<br/>login form / denied / loading"]
    B --> C["LiveStoreProvider<br/>one listener per collection + admin actions"]
    C --> D["DialogsProvider<br/>shared create/assign dialogs"]
    D --> E["PageActivityLogger<br/>page-view log"]
    D --> F["Sidebar + Topbar + CommandPalette"]
    D --> G["LiveGate<br/>spinner until first data, error banner"]
    G --> H["Page view component"]
```

Pages (`page.tsx`) are tiny: they set metadata and render a **View** from
`src/components/views/`. Views read everything from `useLiveStore()`.

### 4.2 Data flow

```mermaid
flowchart LR
    Phone["Android app"] -->|writes| FS[("Firestore")]
    Phone -->|positions| RT[("Realtime DB")]
    Phone -->|request upload URL and confirm upload| API
    Phone -->|direct PUT| R2[("Cloudflare R2")]
    FS -->|onSnapshot| Store["LiveStore (src/lib/store.tsx)"]
    RT -->|onValue| Store
    Store -->|derive: live.ts / insights.ts| Views
    Views -->|admin.ts actions via attempt()| FS
    Views -->|fetch + Bearer ID token| API["/api/* route handlers"]
    API -->|S3 API| R2
    API -->|legacy file operations| SB[("Supabase Storage")]
    API -->|Admin SDK / REST with caller token| FS
```

- **Reads are live and client-side.** `LiveStoreProvider` subscribes once per
  collection (list in §6) after the owner is verified, derives crew status and
  settled sessions, and refreshes a `now` tick every 30 s so statuses go stale
  correctly with no new data.
- **Writes** are functions in `src/lib/admin.ts`; each is wrapped by
  `attempt(label, work, audit)` (in `store.tsx`) which toasts failures and writes
  the audit line (§9).
- **Server routes** exist only where a browser can't be trusted. Each verifies the
  caller's Firebase ID token and role *before touching anything* (§8).
- **Browser cache:** Firestore uses `persistentLocalCache` (IndexedDB, multi-tab) so a
  reload is billed as only the changes. It is wiped on sign-out (`clearSavedData`).
  The sessions query cutoff is rounded to the start of the day so the cached query
  text stays identical all day and can resume.

### 4.3 Folder map

```
src/
  app/
    layout.tsx, globals.css        Root layout, theme tokens (Tailwind 4)
    (dashboard)/                   All pages (see §7) + layout.tsx → AppShell, template.tsx (entrance animation)
    api/                           Server route handlers (see §8)
  components/
    auth/        AuthProvider (auth state, signIn/signOut), AuthGate (login/denied UI)
    layout/      AppShell, Sidebar, Topbar, CommandPalette (Ctrl/⌘K), nav.ts (NAV_ITEMS), DialogsProvider,
                 LiveGate, PageActivityLogger, StorageMeter, ThemeProvider/Toggle
    views/       One big component per page (Overview, LiveMap, Sites, SiteDetail, Projects, ProjectDetail,
                 Crew, CrewProfile, Photos, Attendance, Inventory, Activity, Admins, AuditLog, Storage, Settings)
    domain/      App-specific pieces: dialogs (AddCrew, CreateSite, InventoryEntry, SessionEdit, Assign…),
                 Lightbox/PhotoThumb, maps (GoogleCrewMap, LeafletCrewMap, crewMapShared), PresenceBar/Timeline,
                 StorageUsage/Cleanup panels, reset/ (Reset all data wizard)
    charts/      Recharts wrappers (AttendanceTrend, BarCompare) + Sparkline (plain SVG)
    ui/          shadcn primitives (generated; edit sparingly)
    motion.tsx   Shared easing/animation helpers
  lib/           Logic — see §5, §6, §9 (most files are pure and unit-testable)
  types/domain.ts  Dashboard domain model (mirrors the app's Firebase documents)
public/          Default Next assets (unused by the product)
```

### 4.4 Code conventions seen in the repo

- `lib/live.ts`, `lib/reset.ts`, `lib/cleanup.ts`, `lib/usage.ts`, `lib/photoFiles.ts` use **relative imports with `.ts`
  extensions** so `node --test` can load them. Keep them free of `@/` aliases and framework imports.
- **Pure logic in `lib/`, thin views.** Derivations (hours, late arrivals, "needs attention") live in `insights.ts`.
- `// ponytail:` comments mark **deliberate shortcuts** with the upgrade path (found in `live.ts`, `prefs.ts`, `store.tsx`).
- 🚨 comments mark destructive-path invariants, notably the photo-deletion rule (§10).
- Dates always go through `lib/format.ts` / `lib/time.ts` (Nepal time). Don't call `toLocale…` directly.

## 5. Auth and roles

| `people/{uid}.appRole` | In the dashboard |
|---|---|
| `worker` | Denied: "This account isn't an admin." |
| `owner` ("Admin" in the UI) | Full dashboard, minus superadmin-only items |
| `superadmin` | Everything, plus: Admins page, Audit log, granting/revoking admin, deleting people, Storage cleanup, Reset all data, page-view log |

`AuthProvider` signs in with email/password, then reads `people/{uid}` and
refuses: no profile, `active === false`, or role not owner/superadmin. This mirrors
the Firestore rules (`isOwner()`), it is a UX check — **rules are the real gate**.
Sign-in and sign-out are written to the audit log (`kind: "auth"`); signing out
flushes pending page views, clears the IndexedDB copy and reloads.
Nobody can become superadmin through the app; it is set by hand in the console/seed script.

## 6. Data model (what the dashboard reads and writes)

Same Firebase project as the phone app. Shapes in `src/types/domain.ts`.

| Store / collection | Dashboard reads | Dashboard writes | Notes |
|---|---|---|---|
| Firestore `people` | all docs, live | owner: `siteIds`, `active`, `role`, `email`, `phone`, `team`, `invitedAt`; superadmin: `appRole` only | Created by the person (invite flow uses a 2nd Firebase app). Deleted only via Admin SDK. |
| RTDB `positions/{uid}` | all, live | never (Admin SDK clears `siteId` on site delete) | `lat,lng,accuracy,kind,battery,paused,siteId,lastFixAt`. Indexed on `siteId`. |
| Firestore `sites` | all except legacy id `default` | create, `status`, `projectId` | `{name, code, status, manager, color, projectId?, startedAt, createdAt}` |
| Firestore `projects` | all | create | `{name, code, status, manager, color, startedAt, createdAt}` ⚠️ see §14 |
| Firestore `sessions` | last **15 days** (`start >= dayStart − 15d`, newest first) | owner correction (`start,end,endReason,siteId,editedAt`) | Written by the phone at check-in/out/pause/resume. |
| Firestore `photos` | newest **300** | Delete via `/api/photos/delete`. Create via the Android upload API. | The stored `uri` and optional `thumbUrl` point to R2 or legacy Supabase. |
| Firestore `deletedPhotos` | – | server writes a tombstone before deleting a record | So phones remove their local copy. |
| Firestore `events` | newest **300** | appends ("Site created", "Invite sent", "deactivated"…) | Same shape the phone writes: `{text, kind, type, personId, siteId, at}`. |
| Firestore `inventory` | newest **2000** | owner add / edit / delete | Crew-logged deliveries ("legacy" in the UI now). |
| Firestore `projectInventory`, `siteInventory`, `inventoryUsage` | all / all / newest 2000 | transactional add / allocate / record usage | ⚠️ new, see §14 |
| Firestore `adminAudit` | superadmin only, newest **500** | every admin action | Append-only. |
| Firestore `adminViews` | superadmin only, newest **1000**, only while the tab is open | page views (batched) | High volume, deletable by superadmin. |
| Supabase `Photos` bucket | image URLs (public) | server only | Layout `{personId}/{photoId}.jpg` and `…_thumb.jpg`. |

Not used by the dashboard: `pushTokens`.

### 6.1 Derived values (`src/lib/live.ts`) — read this first

| Constant | Value | Meaning |
|---|---|---|
| `SIGNAL_LOST_AFTER_MS` | 15 min | Checked-in phone silent this long is no longer "online". |
| `STALE_AFTER_MS` | 3 min | Marker activity (`kind`) turns `stale` (same as the phone app). |
| `ABANDONED_SESSION_MS` | 12 h | Cap on a never-closed session; also treats silent phones as not on shift. |

**Presence status** (`deriveCrew`), in priority order: `deactivated` (active=false) → `invited` (has `invitedAt`, never sent a fix)
→ `online` (checked in at a site, not paused, fix ≤15 min old) → `idle` (checked in but paused/silent) → `offline`.
`checkedIn` = position has a `siteId` and the last fix isn't older than 12 h.

**`settleSessions`** closes sessions the phone never closed (dead phone) with `endReason: "timeout"`: at the person's last
fix if they have been silent >15 min, or ≤12 h after start / at the next session's start. **These end times are
estimates**, computed in memory and never stored. Hours (`insights.workedMs`) merge one person's overlapping spans so a
duplicate check-in can't double count; shifts under 1 min don't count; a day >12 h is flagged for correction; arriving after
09:15 Nepal time counts as late.

Other mappers: `toSite`, `toProject`, `toPhoto` (defaults 1600×1200 when size is missing, thumb falls back to original, maps altitude and heading),
`toEvent` (guesses `kind` from the text for old events without a `type`).

`roster` = `crew` filtered to `appRole === "worker"` — every headcount uses it; `crew` includes admins (for names/lookups).

## 7. Pages

Navigation lives in `components/layout/nav.ts`. Page files are in `src/app/(dashboard)/`.

| Route | View | What it does | Who |
|---|---|---|---|
| `/` | `OverviewView` | Today at a glance: online, hours & photos (today/week), attendance trend, "needs attention", per-site headcount, latest photos, live activity | admin |
| `/map` | `LiveMapView` | Last position of every person; filter by site/status; optional Photos layer showing recent photo thumbnails; Google or Leaflet map | admin |
| `/sites`, `/sites/[id]` | `SitesView`, `SiteDetailView` | Site cards; detail has assigned crew (assign sheet), photos, activity, status change, crew map | admin; **delete site: admin or superadmin** |
| `/projects`, `/projects/[id]` | `ProjectsView`, `ProjectDetailView` | **Uncommitted.** Create project; add project stock, allocate to site, record usage (with proof photos), usage history | admin |
| `/crew`, `/crew/[id]` | `CrewView`, `CrewProfileView` | Roster, invite (creates account + emails set-password link), deactivate/reactivate, assign sites; profile with 7-day online/offline timeline, last location | admin; **grant Admin & delete person: superadmin; Worker/Supervisor changes: admin** |
| `/photos` | `PhotosView` | Geotagged gallery filtered by site/person/date/type; thumbnails with hover download; original in lightbox with direct download & PhotoLocationMap; multi-select delete & structured ZIP export (by Project/Site) | admin |
| `/inventory` | `InventoryView` | Crew-logged deliveries per site, totals, add/edit/delete ("Legacy inventory records" section) | admin |
| `/attendance` | `AttendanceView` | Crew × day grid, per-day timeline, edit a session (note → audit log), **timesheet CSV** (logged as an export) | admin |
| `/activity` | `ActivityView` | Event history by type/site | admin |
| `/admins` | `AdminsView` | Who has admin access; grant/revoke | **superadmin** |
| `/audit` | `AuditLogView` | Every admin edit, sign-in, export and failed/refused action | **superadmin** |
| `/storage` | `StorageView` | Firestore (estimated) / RTDB / photo-file usage vs free-tier limits; **Clean up** (flexible presets 1h-365d, calendar cutoff & date range); **Reset all data** | admin sees meters; cleanup+reset superadmin |
| `/settings` | `SettingsView` | Account, per-browser prefs (default site, browser notifications for signal-lost / low battery while the tab is open), theme | admin |

Extras: **Command palette** (Ctrl/⌘K: jump to page/person/site or start a create flow), sidebar **storage meter**
(re-reads at most hourly), collapsible sidebar (remembered per browser), dark/light theme.

A site has a name, code, status, manager, colour and (new) project. **No location** — locations come from phones.

**Crew profile location history:** the location panel offers Today / Last 7 days (Nepal calendar days, including today)
and Custom. Custom accepts any start/end date with hour and minute, interpreted in Nepal time regardless of browser timezone.
Apply range updates both map markers and the history list; the active range is displayed separately from draft edits.
The end minute is inclusive, reversed/invalid ranges are rejected, and there is no seven-day cap on custom ranges.
Custom queries bound both ends of `occurredAt` using the existing personId/occurredAt index; no Android rebuild or schema change is needed.
Green IN and orange OUT markers show recorded GPS snapshots; clicking a history entry focuses its marker and popup
with the action time, site, accuracy, and coordinates. The person's initials still show their last known position,
and the Directions shortcut remains available. Both Google Maps and the OpenStreetMap fallback support these markers.
`useAttendanceHistory` subscribes directly to that person's `events`, ordered/filtered by `occurredAt`, rather than
using the global activity feed's 300-event cap. Missing GPS is shown as Location unavailable; older records are not backfilled.
The Android app writes these fields, including checkout while paused. Deploy the shared `events` personId/occurredAt
index and validation rules from the Android repo before using this history in production.

Inventory access (site detail): use Assigned people > View crew > select a person. The expanded row contains the site-specific inventory access button; the former standalone permission list has been removed. Supervisors/admins have default access; an admin can grant/revoke other people's `inventoryEditSiteIds` through an audited `attempt()` action without changing their role. Removing a site assignment removes its explicit editing grant. The mobile app receives profile changes live. Inventory usage rows show the actual `crew`/`supervisor`/`admin` attribution and clickable proof photos. The provider resolves proof photos older than the recent gallery limit, so usage history does not lose their thumbnails.

Per-person site ordering: Crew profile ? Assigned sites and the Assign sites dialog show the current site first with a green dot / Checked in badge, followed by the most recent different assigned site with Last checked in. After checkout the last site becomes first. Other sites keep their original order. `usePersonSiteVisits` reads complete session history for only the selected person, independently of the dashboard attendance window; history never promotes a removed assignment. The main Sites page remains a shared site list. This uses existing session records and rules, with no new shared fields.

Crew full profile: `CrewSiteAccessPanel` is a compact summary of assigned sites, editing grants and the current checked-in site (including paused location sharing). Manage access opens a responsive drawer with current/last checked-in ordering, search and five-site pagination. Compact rows show a site link and an independent shield access button. Multiple grants can be managed independently. Assign sites closes the drawer and opens the existing assignment sheet. No new shared fields or rules are required.

Inventory access controls everywhere (crew profiles and site/project drawers) share `InventoryEditAccessControl`: the shield button reads View only or Can update. Clicking opens a person/site-specific confirmation for granting or revoking. Cancel/Escape leaves access unchanged; focus starts on Cancel and returns to the access button. Only confirmation performs the existing audited write. Saving blocks duplicate submissions; failures restore the live state with inline feedback. Supervisor/admin default access and deactivated accounts have informational labels instead of buttons.

Assigned people on site/project pages: `AssignedPeoplePanel` is now a compact summary with up to three avatars, assigned/checked-in counts and View crew. It opens a right-hand drawer on desktop and a full-screen sheet on mobile. The page no longer renders a large roster or a duplicate permissions list. The site drawer's Manage assignments action closes the crew drawer before opening the existing assignment sheet.

The drawer retains full-roster search, project site filters/counts, unique project membership and 10/25/50-row pagination. Compact rows show name, job title and presence. Clicking a name opens the existing full profile directly. The entire row header (avatar, job title, status, Quick details affordance and empty space) toggles role, team, check-in/site assignments, hours today when supplied, inventory editing access and the additional Full details link. The name remains an independent profile link and never toggles expansion. In project All sites mode, permissions remain unavailable until a site is selected. Supervisors/admins show Editing enabled by default; deactivated accounts show inventory updates disabled. Confirmed access changes save through `attempt()`/`setInventoryEditAccess`, disable while Saving, retain the live access state until saved, and show inline error feedback on failure.

`crewDrawerState.ts` plus `useCrewDrawerView` preserve open/search/site/page/expanded-person state in tab memory per admin and site/project scope. Following Full details and using browser Back restores the drawer context; closing it preserves filters for the next opening. A full browser reload resets this UI state. The sheet supports Escape/focus management through the existing Base UI primitive. Assigned-people cards and crew row headers use explicit pointer cursors, hover tint/shadow/ring feedback and keyboard focus rings. Subtle avatar/press motion is limited to motion-safe preferences; access buttons and detail links are outside the row toggle. `assignedPeople.ts` still handles scope/search/pagination and the live roster/Firebase schema, queries and rules are unchanged.

Validation includes the pure scope/pagination and drawer-cache tests, plus isolated browser fixtures exercising desktop/mobile layouts, site-specific grants, failed-save rollback, supervisor defaults, pagination and profile-return restoration. Browser fixtures use synthetic local data; they do not mutate production permissions.

Whole-card navigation and stock distribution: the complete Assigned people summary (avatars, label, counts and View crew area) is a single keyboard-accessible sheet trigger. On project detail pages, each Project stock row opens `ProjectStockDistributionSheet` from its name, quantity, progress bar or blank area; Edit/Delete/Mark reviewed remain independent controls. The drawer shows total stock, allocated and unallocated quantities, used stock, and one grouped row per project site with allocated/used/remaining quantities and its percentage of the project stock. Summary cards place each unit beside its quantity. Sites with no allocation remain visible; search matches site name/code. Each in-project site has an inline Allocate here form while project stock is available. It validates the amount against the live project pool and saves through the existing audited `allocateProjectStock` transaction; the live breakdown refreshes after saving. Repeated allocation records for the same stock/site are summed, other stock/project records are excluded, and negative remaining balances are preserved. Orphan/out-of-project allocations and differences from saved project roll-up totals are flagged rather than silently hidden. `stockDistribution.ts` contains the pure arithmetic and tests. Both drawers fill mobile screens; existing live inventory subscriptions supply all data, with no Firebase schema/rule/query changes.

### Site and project name icons (2026-12-15)

`EntityName` consistently pairs site names with Building2 and project names with FolderKanban. Inventory groups/allocated sites, tables, assignment chips, selectors, crew/site/project details, dialogs, activity/history and audit targets use these icons. Existing entity colors and links remain; decorative icons are hidden from assistive technology, and labels truncate safely with full text in a tooltip. Existing leading entity icons are retained rather than doubled. Map popups use an equivalent safe DOM site label. Plain input values, search text, chart data, audit strings and exported cell text stay strings.

### Admin management and Excel exports (2026-12-14)

- Site deletion is available to active Admin (`owner`) and Superadmin accounts, using the same typed-name confirmation and `/api/sites/delete` cascade. The route uses `requireOwner`; worker/supervisor and deactivated profiles remain blocked. Account deletion and bulk cleanup remain superadmin-only. Files/thumbnails are still removed before photo records. Site/project document rules already allow owners; no new rules deployment is needed for this change.
- A site's project name now links directly to `/projects/{id}`. Its adjacent chevron is a separate Change site project control; inventory allocation locks still apply.
- Mobile inventory updates retain their attributed metadata and use a dedicated violet tint/side accent in both themes, distinct from stock warnings. Site and project list cards (including site table rows) show violet On-site updates indicators. Site detail shows a neutral On-site updates indicator; item attribution names the editor and offers Mark reviewed. No Needs review/verification labels are shown. Review applies to mobile inventory changes, not unrelated profile/attendance changes.
- `CrewRoleControl` is available on crew full profiles and in Edit details. It separates confirmed app-role changes from job-title/contact saves. Admins can change other workers/supervisors between those roles; superadmins can also grant/revoke Admin. Nobody changes their own role or another superadmin here. The pure `crewRoles.ts` policy matches existing Firestore rules; role writes use audited `attempt()` actions.
- The toolbar's Export Excel button appears on all data pages: overview, map, sites/projects lists and detail pages, crew/profile, inventory, attendance, photos, activity, roles, audit and storage. Settings has no report. Files are real `.xlsx` workbooks generated with dynamically loaded ExcelJS. Sheets have readable column labels, frozen/filterable headers, numeric quantities, Nepal times and violet field-update rows. Photos export metadata and URLs, not media files. Exports are audited.
- Exports are scoped to the current route (one project/site/person when applicable). The confirmation dialog lists datasets and row counts and states that screen search, filters and pagination do not limit the export. Data comes from the current dashboard snapshot: attendance history and recent photo/event/delivery/usage caps still apply. These limits are repeated in the Export info worksheet; this is not a historical backup. Audit export is restricted to superadmins. Text values stay strings, including formula-like input.

## 8. Server routes (`src/app/api/*`)

Routes use JSON and `Authorization: Bearer <Firebase ID token>`. The admin routes verify the Firebase token and enforce role
and activity checks before reading or modifying storage. The Android upload route uses Firebase Admin to verify the caller
and may be used by active workers. Errors are `{ error }` with the HTTP status.

| Route | Role | Does |
|---|---|---|
| `POST /api/photos/upload` | active Site Tracker user | `prepare` returns temporary R2 PUT permissions for the caller's capture. `complete` verifies the uploads and creates one Firestore record, even if the phone retries a successful request. |
| `/api/photos/delete` | owner | Up to 200 IDs. Resolve each stored URL to its provider, delete the original and distinct thumbnail, write the `deletedPhotos` tombstone, then delete the Firestore record. |
| `GET /api/usage` | owner | Lists object metadata and reports current bucket bytes and file counts. R2 and legacy Supabase are separate measurements. |
| `/api/cleanup` | superadmin | Previews or deletes photos by capture date or eligible unreferenced files. The unreferenced file scan protects recent uploads and the Supabase rollback copies. |
| `/api/reset/preview`, `/api/reset/run` | superadmin | "Reset all data": step-by-step (`photos, people, sites, bulk, positions, notes, files`); bulk = sessions, inventory, events, views, audit. Admin/superadmin accounts are never deleted. Audit goes last so it records the reset. |
| `/api/people/delete` | superadmin | Deletes login (Admin SDK), their photos (files+record), position, push token, profile. History (sessions, inventory, events) stays. Refuses self / other superadmin. Idempotent. |
| `/api/sites/delete` | owner | Deletes site with its photos, inventory, sessions, events; removes it from every person's `siteIds`; clears RTDB `siteId`. Idempotent. |

Photo deletes run **as the caller** so Firestore rules still apply. Android upload finalization uses the Admin SDK after verifying
the user and the uploaded objects and rechecking the capture before creating its record.

## 9. Admin actions and the audit trail

`src/lib/admin.ts` (one function per action) → called from views through `attempt()`:

- `createProject`, `createSite`, `setSiteStatus`, `setSiteProject`, `setSiteCrew`, `setPersonSites`
- `addProjectStock`, `allocateProjectStock` (Firestore **transaction**: can't allocate more than free), `recordInventoryUsage`
  (transaction updating allocation + project roll-up + append-only `inventoryUsage` record: no overdraw)
- `inviteCrew` (see below), `resendInvite`, `setCrewActive`, `setAppRole`
- `updateSession`, `addInventoryEntry`, `updateInventoryEntry`, `deleteInventoryEntry`
- `deletePhotos`, `deletePerson`, `deleteSite` (call the server routes)

**`inviteCrew`:** a *second* Firebase app instance creates the Auth user with a random 20-char throwaway password and lets
that new user write their own `people/{uid}` as `worker` (the only create the rules allow). The admin's own session is untouched.
Then the admin sets `siteIds/email/phone/team/invitedAt`, sends the password-reset email, logs an event, and (superadmin
only, last, separately) sets `appRole: owner`. *Known limit:* if the profile write fails after the Auth user exists, the email
stays registered with no profile — remove it in the Firebase console.

**`attempt(label, work, audit)`** → on success writes an `adminAudit` line (`kind: "change"`, with before→after text from
`auditLog.describeFields`); on failure toasts and writes a `kind: "failed"` line with the reason (`Refused:` prefix when it
was a permission rejection). `logAction()` records non-write actions (CSV export). Audit writes never throw/block.
Rules cap fields: action ≤300, note ≤500, changes ≤1000, reason ≤300, only whitelisted keys.

**Page views** (`viewLog.ts` + `PageActivityLogger`): one tiny `adminViews` doc per page opened or external link followed;
repeats within 5 min dropped, ≤120/hour per tab (state kept in `sessionStorage`), flushed every 10 s in batches of 50 and on tab hide.

> Convention: who edited a session/inventory entry and why goes **only** to the superadmin-only `adminAudit` — the edited
> document just gets `editedAt` (every owner can read those documents).

## 10. Safety invariants (do not break)

1. **A photo is two files + one record.** Whatever deletes a photo must delete the original, the `_thumb.jpg` *and* the Firestore
   record — files first, record last — via `deletePhotoCompletely` (`photoServer.ts`). Deleting only one leaves a broken image or an
   orphan. The provider and object key jointly identify a file. See `docs/READ-BEFORE-BUILDING-PHOTO-DELETION.md` in the app repo.
2. **Keep Firebase Admin, R2, and Supabase keys on the server.** Owner and superadmin permissions still govern dashboard
   actions. The upload endpoint is scoped to files under the signed-in user's ID.
3. **Destructive routes are idempotent and ordered** so a retry finishes a half-done job.
4. **Cleanup/reset require previews and typed confirmation**; ages are limited to the offered list, never free-typed.
5. **Rules are the authority.** UI checks are for clarity; any new collection/field needs a matching block in the app repo's
   `firestore.rules`, deployed (§12).

## 11. UI notes

- Cards = `Panel`; page title = `PageHeader`; empty states = `EmptyState` (`domain/Panel.tsx`).
- Forms: `Field`, `TextInput`, `ChoiceChip` (`domain/FormBits.tsx`). Destructive confirms: `DeleteRecordDialog` (type the name),
  `DeletePhotosDialog`, reset/cleanup typed word.
- Each person has a `color` (same as the phone's map marker) → `PersonAvatar`; status dots pulse when online.
- Dialogs for "create site / add crew / assign" are mounted once in `DialogsProvider` and opened from several places (including
  the command palette).
- Charts: `AttendanceTrend` (hours bars + crew line, two axes), `BarCompare`, `Sparkline`.

## 12. Contract with the Android app (shared Firebase project)

The dashboard and phone share Firebase. Android also calls the dashboard server to authorize and finalize direct uploads to R2.

| Item | Dashboard side | Phone side |
|---|---|---|
| `firestore.rules`, `database.rules.json`, `firestore.indexes.json` | **live in the app repo**; deploy with `firebase deploy --only firestore:rules,firestore:indexes,database` | same |
| `people` fields `siteIds,inventoryEditSiteIds,email,phone,team,invitedAt,active,role,appRole,avatar` | writes the owner-only ones | reads/limited self-edit (`name`,`avatar`) |
| `sessions` `{personId,siteId,start,end?,endReason}` | reads + admin correction | writes at check-in/out/pause/resume |
| RTDB `positions/{uid}.siteId` | reads, clears on site delete | writes while checked in |
| `photos` fields (`uri,thumbUrl,width,height,siteId,personId,personName,task,note,inventoryId,mediaType,…`) | reads, finalizes R2 uploads, deletes | sends metadata after uploading files; older releases still write legacy records |
| `deletedPhotos/{id}` `{personId,takenAt,deletedAt}` | writes tombstone | reads at start/foreground, deletes local copy |
| `events` `{text,kind,type,personId,siteId,at}` plus check-in/out `occurredAt` and optional `location: {lat,lng,accuracy,capturedAt}` | reads, appends; queries per-person location history | writes fresh action time and best-effort GPS snapshots |
| `inventory` entries | edits/deletes (stamps `editedAt`) | creates; creator may log `usage` |
| Time zone / low battery 20% / GPS "good" ≤20 m | `LOW_BATTERY`, `GOOD_ACCURACY_M` | `BATTERY.lowLevel`, `GEOTAG_ACCURACY.goodMeters` |

The inventory usage contract also includes `proofPhotoIds` (maximum six new attachments) and stable mobile usage ids. `inventoryPhotoLinks/{photoId}` stores `{siteId, usageId}` as a per-site proof access anchor; both clients write links with the usage transaction. No media URLs are duplicated. The server photo-deletion flow removes proof anchors after file deletion and tombstone creation, before the photo record. Site deletion also clears anchors and explicit edit grants.

Rollout: deploy the Android repo's updated `firestore.rules` before either client. For existing dashboard usage proofs, run from this repo `node --env-file=.env.local --experimental-strip-types scripts/backfillInventoryPhotoLinks.mts` to review counts, then add `--apply` to backfill links. The script verifies each photo still exists at the usage site, preserves existing links, and prints counts only. It does not change photos or consumption quantities. This migration has not been run against production.

Any schema change is a **two-repo change**: update both `DOCUMENTATION.md` files.

## 13. Tests and health (2026-11-04)

- `npx tsc --noEmit`: clean.
- `node --experimental-strip-types --test …`: 49/49 pass (`live.test.ts`: derivations, sessions, mappers; `reset.test.ts`: selection rules).
- `npm test` fails on Node 22.14 (needs ≥22.18). `npm run lint` and `npm run build` were not run for this document.
- Not covered by tests: all React components, server routes, `admin.ts` transactions, `insights.ts`, `cleanup.ts`, `usage.ts`.

## 14. Current state, gaps and risks

1. **Uncommitted work in progress** (git: 9 modified + 4 new files): Projects (`/projects`, `ProjectsView`, `ProjectDetailView`,
   `lib/projectInventory.ts`), project/site stock allocation and usage, `projectId` on sites, `Project`/stock types, new nav item.
2. 🚨 **Missing Firestore rules for the new collections.** The `firestore.rules` on the app repo's `origin/main` (2026-10-28)
   contains **no rules** for `projects`, `projectInventory`, `siteInventory` or `inventoryUsage`, so default-deny applies.
   `LiveStoreProvider` marks the store `ready` only after `projects` arrives, so if the rules aren't deployed the dashboard
   shows the permission-error banner and **never renders any page**. Verify what is deployed in the Firebase console, then add
   and deploy rules (owner-write, and a crew-read/limited-write design for the phone if crew will use allocations).
3. **Phone app doesn't use the new inventory model yet.** The app still writes the per-entry `inventory` collection; the new
   `projectInventory → siteInventory → inventoryUsage` flow exists only in the dashboard. The Inventory page labels the old data "Legacy".
4. **Environment:** `FIREBASE_ADMIN_*` missing locally (§3). README out of date (§15).
5. **Limits by design:** newest 300 photos / 300 events / 2000 inventory entries / 15 days of sessions are loaded; older data
   isn't shown. Abandoned-session end times are estimates (`ponytail`). Preferences are per-browser (`ponytail`).
   Photos taken before the app recorded a site show under "No site". Alert rules, shift hours, photo retention aren't built
   (nothing would send them without a scheduled job). Hosting must run a Node server.
6. Firestore size on the Storage page is an **estimate**; the Firebase console's Usage tab is exact.
7. Security hygiene seen in the app repo (affects this project): the Supabase bucket is public and not per-user isolated; a
   fixed-password seed admin (`admin@admin.com`) is committed in the app repo's seed script — change before real use.

## 15. Doc drift to fix when convenient

- `README.md` still says the map is OpenStreetMap "no key" (now Google with Leaflet fallback), lists 7 pages (the sidebar has 13 items),
  and omits Projects, Inventory, Storage, Admins, Audit, Settings, superadmin tools and several env vars. It also references
  `.env.local` only and the old `npm test` expectation.
- `AGENTS.md`/`CLAUDE.md` are the Next.js agent notice (auto-managed block) plus a pointer to this documentation.

## 16. Documentation maintenance protocol

Update **this file** and add a line to the changelog in `PROJECT_CONTEXT.md` whenever you change:

| If you change… | Update |
|---|---|
| a route / page / nav item | §7 (and §4.3 if a folder is new) |
| a server route, its role check or env var | §8, §3 |
| a Firestore/RTDB/Supabase field or collection, or a query limit | §6, §12 (+ the app repo's docs and `firestore.rules`) |
| status/hours logic or constants in `live.ts`/`insights.ts` | §6.1 |
| an admin action or what gets audited | §9 |
| a safety rule or destructive path | §10 |
| stack/versions/scripts | §2, §3 |
| a bug fixed or limit found | §13, §14 |

The AI assistant working in this repo is instructed (see `AGENTS.md` and `PROJECT_CONTEXT.md`) to end any reply that changed
behaviour with a one-line reminder to do this.
