import { HttpError, requireOwner } from "@/lib/serverAuth";
import { photoStorageUsage } from "@/lib/storage";

/**
 * Owner-only bucket usage. Report both providers separately while Supabase holds legacy files.
 */
export async function GET(request: Request) {
  try {
    const idToken = (request.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
    if (!idToken) throw new HttpError(401, "Sign in again.");
    await requireOwner(idToken);
    return Response.json(await photoStorageUsage(), { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.warn("[usage] failed —", error);
    return Response.json({ error: "Couldn't read the photo storage usage." }, { status: 500 });
  }
}
