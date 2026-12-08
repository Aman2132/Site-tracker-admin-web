import { PhotoUploadError } from "@/lib/photoUpload";
import { handlePhotoUpload } from "@/lib/photoUploadServer";
import { HttpError } from "@/lib/serverAuth";
import { randomUUID } from "node:crypto";
import { logPhotoUpload, uploadErrorCode, type UploadTrace } from "@/lib/photoUploadDiagnostics";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BODY_BYTES = 16 * 1024;
const json = (body: unknown, status = 200, requestId?: string) => Response.json(body, {
  status, headers: { "cache-control": "no-store", ...(requestId && { "x-photo-upload-request-id": requestId }) },
});

async function readUploadRequest(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    throw new PhotoUploadError(415, "Send photo details as JSON. Upload media directly to R2.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new PhotoUploadError(400, "No photo details were provided.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let payload = "";
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw new PhotoUploadError(413, "Photo details are too large.");
      }
      payload += decoder.decode(value, { stream: true });
    }
    return JSON.parse(payload + decoder.decode());
  } catch (error) {
    if (error instanceof PhotoUploadError) throw error;
    throw new PhotoUploadError(400, "Invalid JSON photo upload request.");
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  const trace: UploadTrace = { requestId: randomUUID(), stage: "authorization_header" };
  const started = Date.now();
  logPhotoUpload(trace, "received");
  try {
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) throw new PhotoUploadError(401, "Sign in again before uploading photos.");
    trace.stage = "read_request";
    const body = await readUploadRequest(request);
    const result = await handlePhotoUpload(token, body, trace);
    logPhotoUpload(trace, "succeeded", { status: 200, durationMs: Date.now() - started });
    return json(result, 200, trace.requestId);
  } catch (error) {
    if (error instanceof PhotoUploadError || error instanceof HttpError) {
      logPhotoUpload(trace, "rejected", { status: error.status, reason: error.message, durationMs: Date.now() - started });
      return json({ error: error.message }, error.status, trace.requestId);
    }
    // SDK errors can contain request metadata. Keep the token and signed URL out of logs.
    logPhotoUpload(trace, "failed", { status: 500, code: uploadErrorCode(error), durationMs: Date.now() - started });
    return json({ error: "Couldn't finish the photo upload. Retry when your connection is available." }, 500, trace.requestId);
  }
}
