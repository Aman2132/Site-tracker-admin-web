import { findOrphans } from "./cleanup";
import { filesOf, photoFileId } from "./photoFiles";
import { r2PhotoStore } from "./r2Storage";
import { bearer, FIRESTORE_DOCUMENTS, firestoreUrl, HttpError } from "./serverAuth";
import { deleteFiles, listBucketFiles, orphanProvider, photoLocations } from "./storage";

/**
 * Server-only photo operations on the Firestore REST API, always with the
 * caller's own sign-in token so the database rules still apply.
 *
 * 🚨 A photo is TWO files + ONE record. deletePhotoCompletely removes the
 * original, the thumbnail AND the record — files first, record last — and is
 * the only function that does it, shared by the single-photo delete route and
 * bulk cleanup. See docs/READ-BEFORE-BUILDING-PHOTO-DELETION.md in the app repo.
 */

interface PhotoFields {
  personId?: { stringValue?: string };
  uri?: { stringValue?: string };
  thumbUrl?: { stringValue?: string; nullValue?: null };
  takenAt?: { integerValue?: string; doubleValue?: number };
}

export interface PhotoRef {
  id: string;
  personId: string;
  fullUrl: string;
  thumbUrl: string;
  takenAt: number;
}

const toRef = (id: string, fields: PhotoFields): PhotoRef => {
  const fullUrl = fields.uri?.stringValue ?? "";
  const thumbnail = fields.thumbUrl;
  // Distinguish a malformed stored thumbnail from an old record with no thumbnail.
  const thumbUrl = !thumbnail || thumbnail.nullValue === null
    ? fullUrl
    : typeof thumbnail.stringValue === "string" ? thumbnail.stringValue : "invalid-thumbnail";
  return {
    id,
    personId: fields.personId?.stringValue ?? "",
    fullUrl,
    thumbUrl,
    takenAt: Number(fields.takenAt?.integerValue ?? fields.takenAt?.doubleValue ?? 0),
  };
};

/**
 * Photo records (just the fields needed to find their files), optionally only
 * those taken before `before`. Oldest first.
 */
export async function queryPhotoRecords(idToken: string, opts: { before?: number; after?: number; limit: number }): Promise<PhotoRef[]> {
  const hasBefore = opts.before != null;
  const hasAfter = opts.after != null;

  let whereClause = {};
  if (hasBefore && hasAfter) {
    whereClause = {
      where: {
        compositeFilter: {
          op: "AND",
          filters: [
            { fieldFilter: { field: { fieldPath: "takenAt" }, op: "GREATER_THAN_OR_EQUAL", value: { integerValue: String(Math.floor(opts.after!)) } } },
            { fieldFilter: { field: { fieldPath: "takenAt" }, op: "LESS_THAN_OR_EQUAL", value: { integerValue: String(Math.floor(opts.before!)) } } },
          ],
        },
      },
    };
  } else if (hasBefore) {
    whereClause = {
      where: {
        fieldFilter: { field: { fieldPath: "takenAt" }, op: "LESS_THAN_OR_EQUAL", value: { integerValue: String(Math.floor(opts.before!)) } },
      },
    };
  } else if (hasAfter) {
    whereClause = {
      where: {
        fieldFilter: { field: { fieldPath: "takenAt" }, op: "GREATER_THAN_OR_EQUAL", value: { integerValue: String(Math.floor(opts.after!)) } },
      },
    };
  }

  const structuredQuery = {
    from: [{ collectionId: "photos" }],
    select: { fields: [{ fieldPath: "personId" }, { fieldPath: "uri" }, { fieldPath: "thumbUrl" }, { fieldPath: "takenAt" }] },
    ...whereClause,
    ...(hasBefore || hasAfter ? { orderBy: [{ field: { fieldPath: "takenAt" }, direction: "ASCENDING" }] } : {}),
    limit: opts.limit,
  };
  const response = await fetch(`${FIRESTORE_DOCUMENTS}:runQuery`, {
    method: "POST",
    headers: { ...bearer(idToken), "content-type": "application/json" },
    body: JSON.stringify({ structuredQuery }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Couldn't read the photo records (${response.status}).`);
  const rows = (await response.json()) as { document?: { name: string; fields?: PhotoFields } }[];
  return rows
    .filter(row => row.document)
    .map(row => toRef(row.document!.name.split("/").pop() ?? "", row.document!.fields ?? {}));
}

/** Every path in the file store that some photo record points to (original or thumbnail). */
export async function findUnreferencedPhotoFiles(idToken: string, now: number) {
  const provider = orphanProvider();
  if (provider === "r2") r2PhotoStore(); // Validate both the bucket and its delivery URL before deleting anything.
  // List files first, then take one Firestore snapshot for every page.
  const files = await listBucketFiles(provider);
  const params = new URLSearchParams({ pageSize: "500", readTime: new Date(Date.now() - 1000).toISOString() });
  for (const field of ["uri", "thumbUrl", "personId"]) params.append("mask.fieldPaths", field);
  const locations = photoLocations();
  const referenced = new Set<string>();
  let recordsSeen = false;
  let providerReferenced = false;
  const seenTokens = new Set<string>();
  do {
    const response = await fetch(`${firestoreUrl("photos")}?${params}`, { headers: bearer(idToken), cache: "no-store" });
    if (!response.ok) throw new HttpError(502, "Couldn't verify all photo references. No orphan files were removed.");
    const page = (await response.json()) as {
      documents?: { fields?: PhotoFields }[];
      nextPageToken?: string;
    };
    for (const document of page.documents ?? []) {
      recordsSeen = true;
      const refs = filesOf(toRef("", document.fields ?? {}), locations);
      if (!refs) throw new HttpError(409, "A photo has an unrecognized storage link. No orphan files were removed.");
      providerReferenced ||= refs.some(file => file.provider === provider);
      for (const file of refs) referenced.add(photoFileId(file));
    }
    if (!page.nextPageToken) break;
    if (seenTokens.has(page.nextPageToken)) throw new HttpError(502, "Couldn't finish checking all photo references.");
    seenTokens.add(page.nextPageToken);
    params.set("pageToken", page.nextPageToken);
  } while (true);
  if (recordsSeen && files.length && !providerReferenced) {
    throw new HttpError(409, "No photo records point to this bucket. No orphan files were removed.");
  }
  return findOrphans(files, referenced, now);
}

/**
 * Leaves a small "this photo was deleted" note (deletedPhotos/{id}) so the crew
 * app can remove its own copy: it finds the photo by who took it and when.
 * Written with PATCH, so running it again just rewrites the same note.
 */
async function writeTombstone(ref: PhotoRef, idToken: string): Promise<void> {
  if (!ref.personId) return; // nothing to match a phone's copy against
  const response = await fetch(firestoreUrl(`deletedPhotos/${encodeURIComponent(ref.id)}`), {
    method: "PATCH",
    headers: { ...bearer(idToken), "content-type": "application/json" },
    body: JSON.stringify({
      fields: {
        personId: { stringValue: ref.personId },
        takenAt: { integerValue: String(Math.floor(ref.takenAt)) },
        deletedAt: { integerValue: String(Date.now()) },
      },
    }),
  });
  if (!response.ok) throw new Error(`Couldn't record the deletion for the crew app (${response.status}).`);
}

/**
 * Deletes one photo completely (files, then a deletion note for the crew app, then the record). Safe to run again after a failure: an
 * already-missing file or record counts as gone. A record whose file isn't in
 * our store is left alone (deleting only the record would orphan the file).
 */
export async function deletePhotoCompletely(id: string, idToken: string): Promise<void> {
  const recordUrl = firestoreUrl(`photos/${encodeURIComponent(id)}`);
  const record = await fetch(recordUrl, { headers: bearer(idToken), cache: "no-store" });
  const removeProofLink = async () => {
    const response = await fetch(firestoreUrl(`inventoryPhotoLinks/${encodeURIComponent(id)}`), { method: "DELETE", headers: bearer(idToken) });
    if (!response.ok && response.status !== 404) throw new Error("Couldn't remove the inventory photo link. Retry the deletion.");
  };
  if (record.status === 404) { await removeProofLink(); return; } // already gone
  if (!record.ok) throw new Error(`Couldn't read the photo record (${record.status}).`);

  const { fields, updateTime } = (await record.json()) as { fields?: PhotoFields; updateTime?: string };
  const ref = toRef(id, fields ?? {});
  const files = filesOf(ref, photoLocations());
  if (!files) throw new Error("This photo has an unrecognized file or thumbnail. No files were removed.");

  await deleteFiles(files);
  // Before the record goes: if this fails the record stays, so a retry finds it again.
  await writeTombstone(ref, idToken);
  await removeProofLink();

  const deleteUrl = updateTime ? `${recordUrl}?${new URLSearchParams({ "currentDocument.updateTime": updateTime })}` : recordUrl;
  const removal = await fetch(deleteUrl, { method: "DELETE", headers: bearer(idToken) });
  if (!removal.ok && removal.status !== 404) {
    throw new Error(`The files were removed but the record couldn't be (${removal.status}). Delete it again once the rules allow it.`);
  }
}
