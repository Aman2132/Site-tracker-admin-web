import { createHash } from "node:crypto";

const MIB = 1024 * 1024;
const WINDOW_MS = 15 * 60 * 1000;
// Older offline queues used only the timestamp. Current captures add a suffix.
const CAPTURE_ID = /^local-[0-9]{1,15}(?:-[a-z0-9]{0,24})?$/;
const UID = /^[A-Za-z0-9_-]{1,128}$/;

export class PhotoUploadError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface UploadObject {
  key: string;
  bytes: number;
  contentType: "image/jpeg" | "video/mp4";
}

export interface CaptureUpload {
  captureId: string;
  mediaType: "photo" | "video";
  originalBytes: number;
  thumbnailBytes?: number;
  revision: string;
}

type PhotoMetadata = Record<string, number | string>;

type UploadRequest =
  | { action: "prepare"; capture: CaptureUpload }
  | { action: "complete"; capture: CaptureUpload; uploadWindow: number; photo: PhotoMetadata };

const invalid = (message: string): never => { throw new PhotoUploadError(400, message); };

function record(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid(`${name} must be an object.`);
  return value as Record<string, unknown>;
}

function boundedNumber(value: unknown, name: string, min: number, max: number, integer = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) {
    return invalid(`${name} is out of range.`);
  }
  return value;
}

function boundedText(value: unknown, name: string, max: number): string {
  if (typeof value !== "string" || value.length > max) return invalid(`${name} is invalid.`);
  return value;
}

function metadata(value: unknown): PhotoMetadata {
  const source = record(value, "Photo details");
  const result: PhotoMetadata = {
    lat: boundedNumber(source.lat, "Latitude", -90, 90),
    lng: boundedNumber(source.lng, "Longitude", -180, 180),
    accuracy: boundedNumber(source.accuracy, "Accuracy", 0, 100_000_000),
    plusCode: boundedText(source.plusCode, "Plus code", 40),
    takenAt: boundedNumber(source.takenAt, "Capture time", 1, Number.MAX_SAFE_INTEGER, true),
    task: boundedText(source.task, "Task", 120),
  };
  for (const [name, limit] of [["personName", 100], ["note", 500], ["siteId", 1500], ["inventoryId", 1500]] as const) {
    if (source[name] != null) result[name] = boundedText(source[name], name, limit);
  }
  for (const [name, min, max, integer] of [
    ["altitude", -100_000, 100_000, false],
    ["heading", 0, 360, false],
    ["width", 1, 100_000, true],
    ["height", 1, 100_000, true],
    ["durationMs", 0, 86_400_000, true],
  ] as const) {
    if (source[name] != null) result[name] = boundedNumber(source[name], name, min, max, integer);
  }
  return result;
}

export function parseUploadRequest(value: unknown): UploadRequest {
  const data = record(value, "Upload request");
  const { action, captureId, mediaType } = data;
  if (action !== "prepare" && action !== "complete") return invalid("Unknown upload action.");
  if (typeof captureId !== "string" || !CAPTURE_ID.test(captureId)) return invalid("Invalid capture ID.");
  if (mediaType !== "photo" && mediaType !== "video") return invalid("Unknown media type.");
  const capture: CaptureUpload = {
    captureId, mediaType,
    originalBytes: boundedNumber(data.originalBytes, "Original size", mediaType === "video" ? 12 : 3, (mediaType === "video" ? 200 : 25) * MIB, true),
    revision: data.revision === undefined ? "" : boundedText(data.revision, "Capture revision", 500),
  };
  if (data.thumbnailBytes !== undefined) {
    capture.thumbnailBytes = boundedNumber(data.thumbnailBytes, "Thumbnail size", 3, 5 * MIB, true);
  }
  if (action === "prepare") return { action, capture };
  return {
    action, capture,
    uploadWindow: boundedNumber(data.uploadWindow, "Upload window", 0, Number.MAX_SAFE_INTEGER, true),
    photo: metadata(data.photo),
  };
}

export function currentUploadWindow(now = Date.now()): number {
  return Math.floor(now / WINDOW_MS);
}

export function assertUploadWindow(window: number, now = Date.now()): void {
  const current = currentUploadWindow(now);
  if (window !== current && window !== current - 1) {
    throw new PhotoUploadError(409, "The upload window expired. Retry to start a fresh upload.");
  }
}

function digest(values: (string | number)[]): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

export function photoDocumentId(uid: string, captureId: string): string {
  if (!UID.test(uid)) throw new PhotoUploadError(403, "This account cannot upload photos.");
  return `r2_${digest([uid, captureId])}`;
}

/** A new window or a changed stamp uses new immutable objects. The Firestore ID stays fixed. */
export function uploadObjects(uid: string, capture: CaptureUpload, window: number): { original: UploadObject; thumbnail?: UploadObject } {
  if (!UID.test(uid)) throw new PhotoUploadError(403, "This account cannot upload photos.");
  const { captureId, mediaType, originalBytes, thumbnailBytes, revision } = capture;
  const version = digest([captureId, mediaType, originalBytes, thumbnailBytes ?? 0, revision, window]);
  const prefix = `${uid}/r2-${captureId}-${version}`;
  const original: UploadObject = mediaType === "video"
    ? { key: `${prefix}.mp4`, bytes: originalBytes, contentType: "video/mp4" }
    : { key: `${prefix}.jpg`, bytes: originalBytes, contentType: "image/jpeg" };
  return { original, ...(thumbnailBytes !== undefined && { thumbnail: {
    key: `${prefix}_thumb.jpg`, bytes: thumbnailBytes, contentType: "image/jpeg",
  } }) };
}

export function matchesFileType(bytes: Uint8Array, contentType: UploadObject["contentType"]): boolean {
  if (contentType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  // Android's MP4 muxer starts the file with the ISO media type box.
  return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}
