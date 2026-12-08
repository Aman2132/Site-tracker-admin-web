import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import type { DocumentSnapshot } from "firebase-admin/firestore";

import { adminAuth, adminDb } from "./firebaseAdmin";
import {
  assertUploadWindow, currentUploadWindow, matchesFileType, parseUploadRequest,
  photoDocumentId, PhotoUploadError, uploadObjects, type UploadObject,
} from "./photoUpload";
import { signUploadObject } from "./photoUploadSigning";
import { r2PhotoStore } from "./r2Storage";
import { logPhotoUpload, uploadErrorCode, uploadProfileDiagnostic, type UploadTrace } from "./photoUploadDiagnostics";

type PhotoStore = ReturnType<typeof r2PhotoStore>;
function requireActive(profile: DocumentSnapshot, trace: UploadTrace) {
  const diagnostic = uploadProfileDiagnostic(profile.exists, profile.get("appRole"), profile.get("active"));
  logPhotoUpload(trace, "profile_checked", diagnostic);
  if (diagnostic.reason) {
    throw new PhotoUploadError(403, "Only active Site Tracker users can upload photos.");
  }
}

function alreadyHandled(uid: string, photo: DocumentSnapshot, tombstone: DocumentSnapshot): boolean {
  for (const record of [photo, tombstone]) {
    if (record.exists && record.get("personId") !== uid) {
      throw new PhotoUploadError(409, "This capture conflicts with an existing photo.");
    }
  }
  // A phone can replay after a successful upload whose reply was lost. A deletion
  // tombstone must prevent that old queue item recreating a deleted photo.
  return photo.exists || tombstone.exists;
}

async function requirePhotoAccount(token: string, trace: UploadTrace): Promise<string> {
  const configuredProject = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (configuredProject && configuredProject !== process.env.FIREBASE_ADMIN_PROJECT_ID) {
    logPhotoUpload(trace, "configuration_rejected", { reason: "firebase_projects_do_not_match" });
    throw new PhotoUploadError(500, "Firebase Admin is not configured for the Site Tracker project.");
  }
  const auth = adminAuth();
  try {
    // Uses this Firebase project as the audience and rejects revoked or disabled accounts.
    const claims = await auth.verifyIdToken(token, true);
    return claims.uid;
  } catch (error) {
    logPhotoUpload(trace, "token_rejected", { code: uploadErrorCode(error) });
    throw new PhotoUploadError(401, "Sign in again before uploading photos.");
  }
}

function objectUrl(store: PhotoStore, object: UploadObject): string {
  const path = object.key.split("/").map(encodeURIComponent).join("/");
  return `${store.publicBaseUrl}/${path}`;
}

async function requireStoredObject(store: PhotoStore, object: UploadObject): Promise<void> {
  const target = { Bucket: store.bucket, Key: object.key };
  try {
    const head = await store.client.send(new HeadObjectCommand(target), { abortSignal: AbortSignal.timeout(12_000) });
    if (head.ContentLength !== object.bytes || head.ContentType !== object.contentType || !head.ETag) {
      throw new PhotoUploadError(409, "The uploaded file does not match the prepared photo. Retry the upload.");
    }
    const signature = await store.client.send(new GetObjectCommand({
      ...target,
      IfMatch: head.ETag,
      Range: "bytes=0-11",
    }), { abortSignal: AbortSignal.timeout(12_000) });
    if (!signature.Body || !signature.ContentRange || signature.ContentLength !== Math.min(12, object.bytes)) {
      if (signature.Body && "destroy" in signature.Body) signature.Body.destroy();
      throw new PhotoUploadError(409, "Could not check the uploaded file type. Retry the upload.");
    }
    if (!matchesFileType(await signature.Body.transformToByteArray(), object.contentType)) {
      throw new PhotoUploadError(409, "The uploaded file is not a supported photo or video.");
    }
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata?.httpStatusCode;
    if (status === 404 || status === 412) {
      throw new PhotoUploadError(409, "The original or thumbnail has not finished uploading. Retry the upload.");
    }
    throw error;
  }
}

export async function handlePhotoUpload(token: string, body: unknown, trace: UploadTrace = { requestId: "direct", stage: "parse_request" }) {
  trace.stage = "parse_request";
  const request = parseUploadRequest(body);
  trace.action = request.action;
  trace.stage = "verify_account";
  const uid = await requirePhotoAccount(token, trace);
  trace.account = createHash("sha256").update(uid).digest("hex").slice(0, 12);
  logPhotoUpload(trace, "account_verified");
  trace.stage = "resolve_capture";
  const id = photoDocumentId(uid, request.capture.captureId);
  trace.stage = "read_profile";
  const db = adminDb();
  const profile = db.collection("people").doc(uid);
  const photo = db.collection("photos").doc(id);
  const tombstone = db.collection("deletedPhotos").doc(id);
  const [profileNow, photoNow, tombstoneNow] = await db.getAll(profile, photo, tombstone);
  trace.stage = "authorize_profile";
  requireActive(profileNow, trace);
  if (alreadyHandled(uid, photoNow, tombstoneNow)) {
    logPhotoUpload(trace, "already_completed");
    return { completed: true };
  }

  trace.stage = "configure_storage";
  const store = r2PhotoStore();
  trace.stage = "validate_upload_window";
  const window = request.action === "prepare" ? currentUploadWindow() : request.uploadWindow;
  assertUploadWindow(window);
  const { original, thumbnail } = uploadObjects(uid, request.capture, window);

  if (request.action === "prepare") {
    trace.stage = "sign_upload";
    const [originalUrl, thumbnailUrl] = await Promise.all([
      signUploadObject(store.client, store.bucket, original),
      thumbnail && signUploadObject(store.client, store.bucket, thumbnail),
    ]);
    return { uploadWindow: window, original: originalUrl, ...(thumbnailUrl && { thumbnail: thumbnailUrl }) };
  }

  trace.stage = "verify_uploaded_files";
  await Promise.all([
    requireStoredObject(store, original),
    thumbnail && requireStoredObject(store, thumbnail),
  ]);

  trace.stage = "save_photo";
  await db.runTransaction(async transaction => {
    const [person, latestPhoto, latestTombstone] = await transaction.getAll(profile, photo, tombstone);
    requireActive(person, trace);
    if (alreadyHandled(uid, latestPhoto, latestTombstone)) return;
    // Keep the final write in the lifetime protected by the dashboard orphan-cleanup grace period.
    assertUploadWindow(window);
    transaction.create(photo, {
      ...request.photo,
      personId: uid,
      mediaType: request.capture.mediaType,
      synced: true,
      uri: objectUrl(store, original),
      ...(thumbnail && { thumbUrl: objectUrl(store, thumbnail) }),
    });
  });
  return { completed: true };
}
