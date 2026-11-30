import { adminAuth, adminDb } from "@/lib/firebaseAdmin";
import { HttpError, requireOwner } from "@/lib/serverAuth";
import type { PersonDoc } from "@/types/domain";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const token = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) throw new HttpError(401, "Sign in again.");
    await requireOwner(token, "Only an active owner can view account contact details.");

    const id = new URL(request.url).searchParams.get("id");
    if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new HttpError(400, "Send a valid crew member ID.");

    const snapshot = await adminDb().collection("people").doc(id).get();
    const profile = snapshot.data() as PersonDoc | undefined;
    if (!profile) throw new HttpError(404, "Crew member not found.");

    const { email } = profile;
    const phone = profile.phone ?? profile.phoneNumber ?? profile.mobile;
    // An explicit blank in the profile is a saved edit. Fall back only for missing fields.
    const account = email == null || phone == null
      ? await adminAuth().getUser(id).catch((error: unknown) => {
          if ((error as { code?: string }).code === "auth/user-not-found") return null;
          throw error;
        })
      : null;

    return Response.json({ email: email ?? account?.email ?? "", phone: phone ?? account?.phoneNumber ?? "" }, { headers });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status, headers });
    console.warn("[people/contact] could not load contact details", error);
    return Response.json({ error: "Could not load account contact details." }, { status: 500, headers });
  }
}
