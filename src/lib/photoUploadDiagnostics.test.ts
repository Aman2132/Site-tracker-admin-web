import assert from "node:assert/strict";
import { test } from "node:test";

import { logPhotoUpload, uploadErrorCode, uploadProfileDiagnostic } from "./photoUploadDiagnostics.ts";

test("uploads require an active profile regardless of role", () => {
  assert.equal(uploadProfileDiagnostic(false, undefined, undefined).reason, "profile_missing");
  for (const role of ["worker", "supervisor", "owner", "superadmin", "custom-role", undefined]) {
    assert.equal(uploadProfileDiagnostic(true, role, true).reason, null);
    assert.equal(uploadProfileDiagnostic(true, role, false).reason, "profile_inactive");
    // Preserve the existing policy for older profiles without an active flag.
    assert.equal(uploadProfileDiagnostic(true, role, undefined).reason, null);
  }
});

test("SDK diagnostics expose error codes without copying messages, URLs or credentials", t => {
  const secret = "https://storage.invalid/?X-Amz-Signature=private-signature";
  assert.equal(uploadErrorCode({ code: "auth/id-token-expired", message: secret }), "auth/id-token-expired");
  assert.equal(uploadErrorCode({ code: 7, message: secret }), 7);
  assert.equal(uploadErrorCode({ code: secret }), undefined);
  assert.equal(uploadErrorCode(new Error(secret)), undefined);
  assert.equal(uploadErrorCode(null), undefined);
  const log = t.mock.method(console, "info", () => {});
  logPhotoUpload({ requestId: "request-1", stage: "verify_account" }, "token_rejected", {
    code: uploadErrorCode({ code: "auth/id-token-expired", message: secret, token: "private-token" }),
  });
  const output = JSON.stringify(log.mock.calls[0].arguments);
  assert.match(output, /request-1/);
  assert.match(output, /auth\/id-token-expired/);
  assert.doesNotMatch(output, /private-signature|private-token|storage\.invalid/);
});
