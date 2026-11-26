import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

import { chunk, type BucketFile } from "./cleanup";
import { httpsBase, PHOTOS_BUCKET, photoFileId, type PhotoFile, type PhotoLocations, type PhotoProvider } from "./photoFiles";
import { r2BucketClient, r2Configured } from "./r2Storage";
import { HttpError } from "./serverAuth";

export type StoredPhotoFile = BucketFile & PhotoFile;
export interface BucketUsage {
  files: number;
  bytes: number;
}

export interface PhotoStorageUsage {
  r2: BucketUsage | null;
  supabase: BucketUsage | null;
  errors: Partial<Record<PhotoProvider, string>>;
}

export const photoLocations = (): PhotoLocations => ({
  supabase: process.env.NEXT_PUBLIC_SUPABASE_URL?.trim(),
  r2: process.env.R2_PUBLIC_BASE_URL?.trim(),
});

/** An R2 deployment preserves unreferenced Supabase copies for rollback. */
export const orphanProvider = (): PhotoProvider => r2Configured() ? "r2" : "supabase";

function supabaseStore() {
  const base = httpsBase(photoLocations().supabase);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new HttpError(500, "Legacy Supabase storage is not configured.");
  const storageUrl = base.href.replace(/\/$/, "") + "/storage/v1/object";
  return { storageUrl, headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" } };
}

async function deleteSupabaseFiles(keys: string[], { storageUrl, headers }: ReturnType<typeof supabaseStore>) {
  for (const batch of chunk(keys, 50)) {
    const response = await fetch(`${storageUrl}/${PHOTOS_BUCKET}`, {
      method: "DELETE", headers, body: JSON.stringify({ prefixes: batch }),
    });
    if (!response.ok) throw new Error(`Supabase refused the file deletion (${response.status}).`);
    const removed = new Set(((await response.json()) as { name: string }[]).map(object => object.name));
    for (const key of batch.filter(key => !removed.has(key))) {
      const path = key.split("/").map(encodeURIComponent).join("/");
      const check = await fetch(`${storageUrl}/info/${PHOTOS_BUCKET}/${path}`, { headers, cache: "no-store" });
      const detail = await check.json().catch(() => null) as { code?: string; statusCode?: string | number; error?: string; message?: string } | null;
      const bucketMissing = /(?:NoSuchBucket|bucket not found)/i.test([detail?.code, detail?.error, detail?.message].join(" "));
      const keyMissing = !bucketMissing && (check.status === 404 ||
        (check.status === 400 && (detail?.code === "NoSuchKey" || String(detail?.statusCode) === "404")));
      if (!keyMissing) throw new Error("Supabase did not confirm removal of every requested file.");
    }
  }
}

async function deleteR2Files(keys: string[], { client, bucket }: ReturnType<typeof r2BucketClient>) {
  for (const batch of chunk(keys, 50)) {
    const outcome = await client.send(new DeleteObjectsCommand({
      Bucket: bucket,
      Delete: { Objects: batch.map(Key => ({ Key })), Quiet: false },
    }));
    const removed = new Set(outcome.Deleted?.map(item => item.Key));
    if (outcome.Errors?.length || batch.some(key => !removed.has(key))) {
      throw new Error("Cloudflare R2 did not confirm removal of every requested file.");
    }
  }
}

/** Validate both connections before removing any file of a mixed-provider photo. */
export async function deleteFiles(files: PhotoFile[]): Promise<void> {
  const supabaseKeys = files.filter(file => file.provider === "supabase").map(file => file.key);
  const r2Keys = files.filter(file => file.provider === "r2").map(file => file.key);
  const supabase = supabaseKeys.length ? supabaseStore() : null;
  const r2 = r2Keys.length ? r2BucketClient() : null;
  if (supabase) await deleteSupabaseFiles(supabaseKeys, supabase);
  if (r2) await deleteR2Files(r2Keys, r2);
  if (files.length) invalidateUsageCache();
}

function bucketFile(provider: PhotoProvider, key: string, size: number | undefined, createdAt?: number): StoredPhotoFile {
  if (!key || size == null || !Number.isSafeInteger(size) || size < 0) {
    throw new Error("The file store returned a file with missing or invalid metadata.");
  }
  return { provider, key, path: photoFileId({ provider, key }), size, ...(Number.isFinite(createdAt) ? { createdAt } : {}) };
}

interface SupabaseObject {
  name: string;
  /** Folders have no id. */
  id: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  metadata?: { size?: number } | null;
}

const LIST_PAGE = 1000;

async function listSupabaseFiles(): Promise<StoredPhotoFile[]> {
  const { storageUrl, headers } = supabaseStore();
  const files: StoredPhotoFile[] = [];
  const seen = new Set<string>();
  const walk = async (prefix: string) => {
    for (let offset = 0; ; offset += LIST_PAGE) {
      const response = await fetch(`${storageUrl}/list/${PHOTOS_BUCKET}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ prefix, limit: LIST_PAGE, offset, sortBy: { column: "name", order: "asc" } }),
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`Supabase refused the file listing (${response.status}).`);
      const page = (await response.json()) as SupabaseObject[];
      for (const item of page) {
        const key = prefix ? `${prefix}/${item.name}` : item.name;
        if (!item.name || item.name.includes("/") || seen.has(key)) throw new Error("Supabase returned an inconsistent file listing.");
        seen.add(key);
        if (item.id === null) await walk(key);
        else files.push(bucketFile("supabase", key, item.metadata?.size, Date.parse(item.updated_at ?? item.created_at ?? "")));
      }
      if (page.length < LIST_PAGE) return;
    }
  };
  await walk("");
  return files;
}

async function listR2Files(): Promise<StoredPhotoFile[]> {
  const { client, bucket } = r2BucketClient();
  const files: StoredPhotoFile[] = [];
  const seenKeys = new Set<string>();
  const seenTokens = new Set<string>();
  let token: string | undefined;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: LIST_PAGE, ContinuationToken: token }));
    for (const item of page.Contents ?? []) {
      if (!item.Key || seenKeys.has(item.Key)) throw new Error("Cloudflare R2 returned an inconsistent file listing.");
      seenKeys.add(item.Key);
      files.push(bucketFile("r2", item.Key, item.Size, item.LastModified?.getTime()));
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
    if (page.IsTruncated && (!token || seenTokens.has(token))) throw new Error("Cloudflare R2 did not finish the file listing.");
    if (token) seenTokens.add(token);
  } while (token);
  return files;
}

export const listBucketFiles = (provider: PhotoProvider): Promise<StoredPhotoFile[]> =>
  provider === "r2" ? listR2Files() : listSupabaseFiles();

export const configuredProviders = (): PhotoProvider[] => [
  ...(r2Configured() ? ["r2"] as const : []),
  ...(photoLocations().supabase || process.env.SUPABASE_SERVICE_ROLE_KEY ? ["supabase"] as const : []),
];

const USAGE_MAX_AGE_MS = 5 * 60 * 1000;
type CachedUsage = { expires: number; request: Promise<BucketUsage> };
const usageCache = new Map<PhotoProvider, CachedUsage>();
export const invalidateUsageCache = () => usageCache.clear();

/** Count and sum file metadata only. Warm server instances share each recent listing. */
function bucketUsage(provider: PhotoProvider): Promise<BucketUsage> {
  const cached = usageCache.get(provider);
  const now = Date.now();
  if (cached && cached.expires > now) return cached.request;
  const request = listBucketFiles(provider).then(
    files => ({ files: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0) }),
    error => {
      if (usageCache.get(provider)?.request === request) usageCache.delete(provider);
      throw error;
    },
  );
  usageCache.set(provider, { expires: now + USAGE_MAX_AGE_MS, request });
  return request;
}

export async function photoStorageUsage(): Promise<PhotoStorageUsage> {
  const providers = configuredProviders();
  if (!providers.length) throw new HttpError(500, "Photo storage is not configured.");
  const results = await Promise.allSettled(providers.map(bucketUsage));
  const usage: PhotoStorageUsage = { r2: null, supabase: null, errors: {} };
  results.forEach((result, index) => {
    const provider = providers[index];
    if (result.status === "fulfilled") usage[provider] = result.value;
    else {
      const label = provider === "r2" ? "Cloudflare R2" : "legacy Supabase";
      usage.errors[provider] = result.reason instanceof HttpError ? result.reason.message : `Couldn't read ${label} usage.`;
    }
  });
  return usage;
}
