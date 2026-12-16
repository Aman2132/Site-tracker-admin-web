# Project context — Site Tracker Admin Dashboard

Read this first (it is short). Full detail: [DOCUMENTATION.md](DOCUMENTATION.md).
Sibling repo: the Android app, `C:\Projects\Perso\Site-tracker` (Expo/React Native). Same Firebase project.

## What this is, in five lines

- Next.js 16 (App Router) + React 19 + TS + Tailwind 4 + shadcn. **No own backend/database**: the browser talks to Firebase directly.
- Only active **owner / superadmin** accounts may sign in (`people/{uid}.appRole`). Firestore **rules are the real gate** and live in the *app* repo.
- Live data: one `onSnapshot` per collection in `src/lib/store.tsx`, derived by `src/lib/live.ts` (read it first).
- Server routes (`src/app/api/*`) only for what a browser can't do: delete photo files / login accounts / bulk wipes (service keys).
- All dates are **Nepal time (UTC+5:45)** via `src/lib/time.ts` / `format.ts`.

## Commands

`npm run dev` · `npm run build` · `npm run lint` · `npx tsc --noEmit` · `npm test` (needs Node ≥ 22.18, otherwise
`node --experimental-strip-types --test src/lib/live.test.ts src/lib/reset.test.ts`).

## Rules for working here

1. **Next.js 16 differs from what you may remember.** Read the matching guide in `node_modules/next/dist/docs/` before framework-level changes (`AGENTS.md`).
2. **Don't break the photo-deletion invariant**: original + `_thumb.jpg` + Firestore record, files first, record last, only through `deletePhotoCompletely`.
3. Writes go through `src/lib/admin.ts`, called with `attempt()` so they toast on failure and are audited (`adminAudit`).
4. `lib/live.ts`, `reset.ts`, `cleanup.ts`, `usage.ts`, `photoFiles.ts` stay pure: relative imports **with `.ts`**, no `@/` alias, no React — they're unit-tested with `node --test`.
5. Never import `firebaseAdmin.ts` or read `SUPABASE_SERVICE_ROLE_KEY` in client code. Never print, log or commit secret values (`.env*` is gitignored).
6. A new collection/field = a rules change in the **app repo** (`firestore.rules`) + deploy, and an update to **both** `DOCUMENTATION.md` files.
7. Never `git commit` / `git push` unless the user asks in that moment (house rule in the app repo, kept here too).

## Current state (2026-11-04)

- Branch `develop` @ `857088f` + **uncommitted** Projects / project-stock / allocation work (see DOCUMENTATION §14).
- 🚨 Known blocker: `projects`, `projectInventory`, `siteInventory`, `inventoryUsage` have **no Firestore rules** in the app repo's `origin/main` → dashboard shows a permission error and renders nothing until rules are added and deployed.
- Phone app does not yet use the new inventory model (still writes `inventory`).
- Local `.env` lacks `FIREBASE_ADMIN_*` → people/site deletion routes return 500.
- `npm test` fails on Node 22.14 (type stripping); `tsc` clean; 49 tests pass with the flag.

## Codebase Knowledge Graph (Graphify)

- Structural graph & dependency report: [graphify-out/GRAPH_REPORT.md](graphify-out/GRAPH_REPORT.md) (1021 nodes, 3963 edges, 34 communities).
- Interactive visualizer: `graphify-out/graph.html` (open in browser).
- To generate/refresh the graph: `graphify . --code-only; graphify cluster-only .`.

## 📌 Documentation protocol (standing instruction for the AI assistant)

**Keep reminding the user to update the documentation.** After any task that changes code, config, schema, env vars, routes or UI
behaviour, finish the reply with one line, e.g.:

> 📝 Docs: update DOCUMENTATION.md §<n> (<what>) and add a line to the changelog in PROJECT_CONTEXT.md — want me to do it?

- Offer to make the edit (or make it, if the user already said to keep docs in sync). Use the sync table in DOCUMENTATION.md §16.
- If the change touches shared Firebase data, also remind about the Android repo's `DOCUMENTATION.md`.
- At the start of a session in this repo, skim this file; if the working tree has changes the docs don't mention, say so.
- Don't nag on pure questions or no-op tasks. One line, not a lecture.

## Changelog (newest first)

| Date | Change | Docs updated |
|---|---|---|
| 2026-12-15 | Standardized Building2 site and FolderKanban project name icons across dashboard labels, selectors, inventory groups, history and map popups, preserving links/colors and accessible names. | yes |
| 2026-12-14 | Replaced inventory Needs review labels with violet field-update highlighting and neutral On-site updates indicators; retained editor attribution and Mark reviewed, with matching Excel colors. | yes |
| 2026-12-14 | Enabled admin site deletion, linked site project names, added mobile-inventory review notices, confirmed crew role controls and route-scoped Excel exports on data screens. Existing Firebase contract/rules reused. | yes |
| 2026-12-10 | Collapsed crew site access into a compact summary and management drawer; replaced all inventory access checkboxes with shield state buttons and grant/revoke confirmation dialogs. | yes |
| 2026-12-10 | Added current-site banner and searchable, paginated per-site inventory permission controls to crew full profiles; supports multiple independent grants using existing rules. | yes |
| 2026-12-10 | Placed stock units beside quantities in the project stock distribution summary cards. | yes |
| 2026-12-10 | Added inline per-site stock allocation inside the project stock distribution drawer, using the existing audited transaction and live totals. No Firebase contract change. | yes |
| 2026-12-10 | Made entire crew row headers expand/collapse quick details while preserving name-to-profile links; added pointer cursors and hover/focus feedback to crew rows and assigned-people cards, with reduced-motion support. | yes |
| 2026-12-10 | Made Assigned people summaries fully clickable; project stock rows now open responsive site-distribution drawers with allocation/use/remaining totals and search. Edit/delete/review remain independent. Added aggregation tests and browser checks; no Firebase changes. | yes |
| 2026-12-10 | Crew drawer names now open full profiles directly; a separate Quick details control expands brief information and site-scoped inventory access. | yes |
| 2026-12-10 | Replaced large assigned-people/permission lists with compact summaries and responsive crew drawers; added expandable details, site-scoped inventory checkboxes with saving/rollback, full-profile links and preserved return context. Kept filters/pagination; no Firebase changes. | yes |
| 2026-12-10 | Added pagination to site/project Assigned people lists: 10/25/50 rows, Previous/Next controls, ranges and automatic resets after filtering or matching membership changes. Filters still search the full live roster; no Firebase changes. | yes |
| 2026-12-10 | Added searchable Assigned people panels to site/project pages, including all roles/statuses, unique project membership, site assignment badges and a per-site project filter with counts. Reuses live roster; no Firebase changes. | yes |
| 2026-12-10 | Prioritized current and most recent different assigned sites with Checked in / Last checked in tags on mobile Home/Inventory and dashboard per-person lists; reused full session history and added a per-person mobile cache. | yes |
| 2026-12-10 | Added assigned-site inventory viewing, delegated edit access, shared camera/inventory usage drafts, optional proof photos, durable idempotent sync and mobile/dashboard proof viewing; added rules tests and historical proof-link backfill. Rules deploy and production backfill pending. | yes |
| 2026-12-08 | Added custom start/end dates, hours and minutes to crew location history, with Apply range, Nepal-time validation and inclusive end minutes. Map and list share the selected range; existing index suffices. | yes |
| 2026-12-08 | Added check-in/out GPS history to crew profile maps with Today / Last 7 days filters, markers and accuracy/time details for Google Maps and OpenStreetMap. Requires the Android app's updated event rules and composite index. | yes |
| 2026-11-26 | Added Cloudflare R2 photo uploads through the dashboard server and support for R2 and legacy Supabase usage, deletion, and cleanup. | yes |
| 2026-11-05 | Fixed ZIP export progress flood and re-render loop (throttled JSZip progress & toast updates); resolved PhotoThumb nested button hydration error and tuned LCP preloading. | yes |
| 2026-11-05 | Added photo hover & Lightbox download buttons; wired bulk ZIP export with Project/Site folders & metadata; added flexible time & calendar cleanup in Storage. | yes |
| 2026-11-05 | Added PhotoLocationMap (embedded mini-map with photo thumbnail pin, azimuth heading cone, and altitude) in Lightbox; added Photos layer toggle with thumbnail pins on LiveMapView. | yes |
| 2026-11-05 | Updated SitePhoto domain model with altitude and heading fields matching Android app EXIF additions. | yes |
| 2026-11-04 | Generated Graphify knowledge graph (`graph.json`, `GRAPH_REPORT.md`, 1021 nodes, 3963 edges) under git Option B. | yes |
| 2026-11-04 | Created `DOCUMENTATION.md`, `PROJECT_CONTEXT.md`; added pointer in `AGENTS.md`. Full codebase review (dashboard + Android app at `origin/main`). | yes (initial) |

