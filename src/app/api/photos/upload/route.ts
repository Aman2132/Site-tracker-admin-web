import { PhotoUploadError } from "@/lib/photoUpload";
import { handlePhotoUpload } from "@/lib/photoUploadServer";
import { HttpError } from "@/lib/serverAuth";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BODY_BYTES = 16 * 1024;
const json = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { "cache-control": "no-store" },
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
  try {
    const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) throw new PhotoUploadError(401, "Sign in again before uploading photos.");
    return json(await handlePhotoUpload(token, await readUploadRequest(request)));
  } catch (error) {
    if (error instanceof PhotoUploadError || error instanceof HttpError) {
      return json({ error: error.message }, error.status);
    }
    // SDK errors can contain request metadata. Keep the token and signed URL out of logs.
    console.warn("[photo upload] failed", error instanceof Error ? error.name : "UnknownError");
    return json({ error: "Couldn't finish the photo upload. Retry when your connection is available." }, 500);
  }
}
