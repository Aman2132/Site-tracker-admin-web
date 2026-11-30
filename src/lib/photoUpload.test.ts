import assert from "node:assert/strict";
import { test } from "node:test";
import { S3Client } from "@aws-sdk/client-s3";

import { assertUploadWindow, currentUploadWindow, matchesFileType, parseUploadRequest, photoDocumentId, uploadObjects } from "./photoUpload.ts";
import { signUploadObject } from "./photoUploadSigning.ts";

const payload = {
  action: "prepare", captureId: "local-1794999835490-ino2ch", mediaType: "photo",
  originalBytes: 450_000, thumbnailBytes: 20_000,
};
const photo = { lat: 27.7, lng: 85.3, accuracy: 10, plusCode: "7MV7P8XJ", takenAt: 1794999835490, task: "Survey" };

test("upload validation preserves known metadata and discards untrusted ownership, paths, and local state", () => {
  const parsed = parseUploadRequest({
    ...payload, action: "complete", uploadWindow: 1, revision: "Updated note",
    photo: { ...photo, altitude: 1300, heading: 45, inventoryId: "inventory-1", note: "Updated note",
      personId: "someone-else", uri: "https://other.invalid/capture.jpg", synced: true, localThumbUri: "file:///preview" },
  });
  assert.equal(parsed.action, "complete");
  assert.deepEqual(parsed.photo, { ...photo, altitude: 1300, heading: 45, inventoryId: "inventory-1", note: "Updated note" });
  assert.equal(parsed.capture.revision, "Updated note");
});

test("capture IDs, byte limits and upload windows reject malformed or stale requests", () => {
  assert.throws(() => parseUploadRequest({ ...payload, captureId: "../somebody" }), /capture ID/);
  assert.equal(parseUploadRequest({ ...payload, captureId: "local-1794999835490" }).capture.captureId, "local-1794999835490");
  assert.throws(() => parseUploadRequest({ ...payload, originalBytes: 25 * 1024 * 1024 + 1 }), /Original size/);
  assert.throws(() => parseUploadRequest({ ...payload, thumbnailBytes: 5 * 1024 * 1024 + 1 }), /Thumbnail size/);
  assert.throws(() => parseUploadRequest({ ...payload, action: "complete", uploadWindow: 1.5, photo }), /Upload window/);
  const now = 1794999835490;
  const window = currentUploadWindow(now);
  assert.doesNotThrow(() => assertUploadWindow(window - 1, now));
  assert.throws(() => assertUploadWindow(window - 2, now), /expired/);
  assert.throws(() => assertUploadWindow(window + 1, now), /expired/);
});

test("retries keep their document ID while new windows and revisions get distinct safe object keys", () => {
  const { capture } = parseUploadRequest(payload);
  const uid = "worker42";
  const id = photoDocumentId(uid, capture.captureId);
  assert.match(id, /^r2_[a-f0-9]{64}$/);
  assert.equal(photoDocumentId(uid, capture.captureId), id);
  assert.notEqual(photoDocumentId("another", capture.captureId), id);
  assert.throws(() => uploadObjects("worker42/../another", capture, 100), /cannot upload/);

  const { original, thumbnail } = uploadObjects(uid, capture, 100);
  assert.match(original.key, /^worker42\/r2-local-[0-9]+-[a-z0-9]+-[a-f0-9]{64}\.jpg$/);
  assert.equal(thumbnail?.key, original.key.replace(/\.jpg$/, "_thumb.jpg"));
  assert.deepEqual(uploadObjects(uid, capture, 100).original, original);
  assert.notEqual(uploadObjects(uid, capture, 101).original.key, original.key);
  assert.notEqual(uploadObjects(uid, { ...capture, revision: "Restamped" }, 100).original.key, original.key);
});

test("signed R2 upload binds the content type, byte length and create-only condition", async () => {
  const client = new S3Client({
    region: "auto", endpoint: "https://fake.r2.cloudflarestorage.com", forcePathStyle: true,
    credentials: { accessKeyId: "fake-public-id", secretAccessKey: "fake-secret" },
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
  try {
    const { capture } = parseUploadRequest(payload);
    const object = uploadObjects("worker42", capture, 100).original;
    const signed = await signUploadObject(client, "test-bucket", object);
    const url = new URL(signed.url);
    assert.equal(url.origin, "https://fake.r2.cloudflarestorage.com");
    assert.equal(url.pathname, `/test-bucket/${object.key}`);
    assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
    assert.deepEqual(url.searchParams.get("X-Amz-SignedHeaders")?.split(";"), ["content-length", "content-type", "host", "if-none-match"]);
    assert.deepEqual(signed.headers, { "Content-Type": "image/jpeg", "Content-Length": "450000", "If-None-Match": "*" });
  } finally {
    client.destroy();
  }
});

test("checks JPEG and MP4 signature bytes rather than trusting the object content type", () => {
  assert.ok(matchesFileType(Uint8Array.of(0xff, 0xd8, 0xff), "image/jpeg"));
  assert.ok(matchesFileType(Uint8Array.of(0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0), "video/mp4"));
  assert.equal(matchesFileType(Uint8Array.of(0x3c, 0x68, 0x74), "image/jpeg"), false);
  assert.equal(matchesFileType(Uint8Array.of(0xff, 0xd8, 0xff), "video/mp4"), false);
});
