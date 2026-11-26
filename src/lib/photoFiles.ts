/** Storage identities keep a migrated object separate from its Supabase backup. */
export type PhotoProvider = "supabase" | "r2";
export interface PhotoFile {
  provider: PhotoProvider;
  key: string;
}

export interface PhotoLocations {
  supabase?: string;
  r2?: string;
}

export const PHOTOS_BUCKET = "Photos";
export const photoFileId = ({ provider, key }: PhotoFile): string => provider + ":" + key;

export function httpsBase(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash ? url : null;
  } catch {
    return null;
  }
}

function keyFromPath(path: string): string | null {
  try {
    const parts = path.split("/").map(decodeURIComponent);
    if (parts.some(part => !part || part === "." || part === ".." || /[/\\\u0000-\u001f\u007f]/.test(part))) return null;
    return parts.join("/");
  } catch {
    return null;
  }
}

/** Parse only media URLs beneath an exact configured HTTPS origin and path. */
export function photoFileFromUrl(value: string, locations: PhotoLocations): PhotoFile | null {
  let url: URL;
  try {
    // URL canonicalizes dot segments and backslashes before we see its pathname.
    const rawPath = value.split(/[?#]/, 1)[0];
    if (rawPath.includes("\\") || /\/(?:\.|%2e){1,2}(?:\/|$)/i.test(rawPath)) return null;
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;

  for (const provider of ["supabase", "r2"] as const) {
    const base = httpsBase(locations[provider]);
    if (!base || base.origin !== url.origin) continue;
    const prefix = base.pathname.replace(/\/$/, "") + (provider === "supabase" ? "/storage/v1/object/public/" + PHOTOS_BUCKET : "") + "/";
    if (!url.pathname.startsWith(prefix)) continue;
    const key = keyFromPath(url.pathname.slice(prefix.length));
    return key === null ? null : { provider, key };
  }
  return null;
}

/** Return null for any unknown reference, including a distinct unrecognized thumbnail. */
export function filesOf(photo: {
  fullUrl: string;
  thumbUrl?: string | null;
  personId?: string;
}, locations: PhotoLocations): PhotoFile[] | null {
  const original = photoFileFromUrl(photo.fullUrl, locations);
  if (!original) return null;
  const files = [original];
  if (photo.thumbUrl && photo.thumbUrl !== photo.fullUrl) {
    const thumbnail = photoFileFromUrl(photo.thumbUrl, locations);
    if (!thumbnail) return null;
    if (photoFileId(original) !== photoFileId(thumbnail)) files.push(thumbnail);
  }
  if (photo.personId && files.some(file => !file.key.startsWith(photo.personId + "/"))) return null;
  return files;
}
