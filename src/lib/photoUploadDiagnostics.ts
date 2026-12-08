/** Only explicit diagnostic fields belong in upload logs, never request bodies or SDK errors. */
export interface UploadTrace {
  requestId: string;
  stage: string;
  action?: "prepare" | "complete";
  account?: string;
}

export function uploadProfileDiagnostic(exists: boolean, role: unknown, active: unknown) {
  return {
    profileExists: exists,
    role: typeof role === "string" ? role.replace(/[^a-z_-]/gi, "?").slice(0, 32) : "missing",
    active: active !== false,
    reason: !exists ? "profile_missing" : active === false ? "profile_inactive" : null,
  };
}

export function uploadErrorCode(error: unknown): string | number | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  const code = error.code;
  if (typeof code === "number" && Number.isInteger(code) && code >= 0 && code <= 16) return code;
  return typeof code === "string" && /^(auth|firestore)\/[a-z-]{1,60}$/.test(code) ? code : undefined;
}

export function logPhotoUpload(trace: UploadTrace, event: string, details: {
  status?: number; reason?: string | null; code?: string | number; durationMs?: number;
  profileExists?: boolean; role?: string; active?: boolean;
} = {}) {
  console.info("[photo upload]", { ...trace, event, ...details });
}
