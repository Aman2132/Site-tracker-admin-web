import { chunk, cutoffFor, sumBytes, type CleanupPreview, type CleanupResult } from "@/lib/cleanup";
import { filesOf, photoFileId } from "@/lib/photoFiles";
import { deletePhotoCompletely, findUnreferencedPhotoFiles, queryPhotoRecords } from "@/lib/photoServer";
import { HttpError, requireSuperadmin } from "@/lib/serverAuth";
import { deleteFiles, listBucketFiles, photoLocations } from "@/lib/storage";

/**
 * 🚨 Bulk cleanup of the photo store: old photos (file + thumbnail + record) and
 * orphan files. Superadmin only, checked before anything is read or touched.
 *
 * `preview` only reads. `run` deletes one batch and reports what is still left
 * (found by looking again, not by counting what we deleted), so the dashboard
 * can loop until nothing remains and can show that the data is really gone.
 * Everything to delete is worked out here from the database and the file store;
 * the request only names the kind and the age.
 */
const BATCH = 100;
/** The most records one request looks at when counting; a preview beyond this says "at least". */
const SCAN_LIMIT = 5000;

type Kind = "photos" | "orphans";

interface Body {
  kind?: unknown;
  mode?: unknown;
  olderThanDays?: unknown;
  beforeMs?: unknown;
  afterMs?: unknown;
  scopeLabel?: unknown;
}

export async function POST(request: Request) {
  try {
    const idToken = (request.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
    if (!idToken) throw new HttpError(401, "Sign in again.");
    await requireSuperadmin(idToken);

    const body = (await request.json().catch(() => null)) as Body | null;
    const kind = body?.kind as Kind | undefined;
    const mode = body?.mode;
    if (kind !== "photos" && kind !== "orphans") throw new HttpError(400, "Unknown cleanup.");
    if (mode !== "preview" && mode !== "run") throw new HttpError(400, "Unknown mode.");
    let before: number | null = null;
    let afterMs: number | undefined = undefined;
    let scopeLabel: string | null = null;
    let olderDays: number | null = null;

    if (kind === "photos") {
      if (body?.beforeMs != null) {
        before = Number(body.beforeMs);
        if (isNaN(before) || before > Date.now() + 60000) {
          throw new HttpError(400, "Invalid date cutoff.");
        }
        if (body?.afterMs != null) {
          afterMs = Number(body.afterMs);
          if (isNaN(afterMs) || afterMs > before) {
            throw new HttpError(400, "Invalid date range: start cannot be after end.");
          }
        }
        scopeLabel = typeof body?.scopeLabel === "string" ? body.scopeLabel : null;
      } else {
        olderDays = Number(body?.olderThanDays);
        if (isNaN(olderDays) || olderDays <= 0) {
          throw new HttpError(400, `Choose an age or date cutoff.`);
        }
        before = cutoffFor(olderDays, Date.now());
        scopeLabel = `older than ${olderDays} days`;
      }
    }

    const now = Date.now();
    const ctx = { idToken, now };
    const scope = { before: before!, after: afterMs, olderDays, scopeLabel };
    if (mode === "preview") {
      const preview = kind === "photos" ? await previewPhotos(ctx, scope) : await previewOrphans(ctx);
      return Response.json({ preview });
    }

    const { deleted, failed } = kind === "photos" ? await runPhotos(ctx, { before: before!, after: afterMs }) : await runOrphans(ctx);
    const remaining = kind === "photos"
      ? (await queryPhotoRecords(idToken, { before: scope.before, after: scope.after, limit: SCAN_LIMIT })).length
      : (await findUnreferencedPhotoFiles(idToken, now)).length;
    const result: CleanupResult = { kind, deleted, failed, remaining };
    return Response.json({ result });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.warn("[cleanup] failed —", error);
    return Response.json({ error: error instanceof Error ? error.message : "Cleanup failed." }, { status: 500 });
  }
}

interface Ctx {
  idToken: string;
  now: number;
}

interface PhotoScope {
  before: number;
  after?: number;
  olderDays?: number | null;
  scopeLabel?: string | null;
}

async function previewPhotos({ idToken }: Ctx, scope: PhotoScope): Promise<CleanupPreview> {
  const records = await queryPhotoRecords(idToken, { before: scope.before, after: scope.after, limit: SCAN_LIMIT + 1 });
  const countExact = records.length <= SCAN_LIMIT;
  const locations = photoLocations();
  const refs = records.slice(0, SCAN_LIMIT).map(record => filesOf(record, locations));
  const files = refs.flatMap(ref => ref ?? []);
  const providers = new Set(files.map(file => file.provider));
  const sizes = new Map((await Promise.all(Array.from(providers, listBucketFiles))).flat()
    .map(file => [photoFileId(file), file.size]));
  const unique = new Set(files.map(photoFileId));
  const bytes = Array.from(unique).reduce((sum, key) => sum + (sizes.get(key) ?? 0), 0);
  return {
    kind: "photos",
    olderThanDays: scope.olderDays ?? null,
    beforeMs: scope.before,
    afterMs: scope.after ?? null,
    scopeLabel: scope.scopeLabel ?? null,
    count: Math.min(SCAN_LIMIT, records.length),
    countExact,
    bytes: refs.includes(null) ? null : bytes,
    bytesExact: countExact && !refs.includes(null),
  };
}

async function previewOrphans({ idToken, now }: Ctx): Promise<CleanupPreview> {
  const orphans = await findUnreferencedPhotoFiles(idToken, now);
  return { kind: "orphans", olderThanDays: null, count: orphans.length, bytes: sumBytes(orphans), bytesExact: true };
}

async function runPhotos({ idToken }: Ctx, scope: { before: number; after?: number }) {
  const batch = await queryPhotoRecords(idToken, { before: scope.before, after: scope.after, limit: BATCH });
  const deleted = { count: 0 };
  const failed: { id: string; reason: string }[] = [];
  for (const record of batch) {
    try {
      await deletePhotoCompletely(record.id, idToken);
      deleted.count += 1;
    } catch (error) {
      failed.push({ id: record.id, reason: error instanceof Error ? error.message : "Unknown error" });
    }
  }
  return { deleted: deleted.count, failed };
}

async function runOrphans({ idToken, now }: Ctx) {
  const orphans = (await findUnreferencedPhotoFiles(idToken, now)).slice(0, BATCH);
  let deleted = 0;
  const failed: { id: string; reason: string }[] = [];
  for (const group of chunk(orphans, 50)) {
    try {
      await deleteFiles(group);
      deleted += group.length;
    } catch (error) {
      for (const file of group) failed.push({ id: file.path, reason: error instanceof Error ? error.message : "Unknown error" });
    }
  }
  return { deleted, failed };
}
