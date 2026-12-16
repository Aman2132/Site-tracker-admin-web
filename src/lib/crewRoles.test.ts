import assert from "node:assert/strict";
import { test } from "node:test";
import { editableCrewRoles } from "./crewRoles.ts";

test("role promotion follows admin and superadmin boundaries", () => {
  assert.deepEqual(editableCrewRoles("admin", "owner", { id: "worker", appRole: "worker" }), ["worker", "supervisor"]);
  assert.deepEqual(editableCrewRoles("root", "superadmin", { id: "worker", appRole: "worker" }), ["worker", "supervisor", "owner"]);
  assert.deepEqual(editableCrewRoles("admin", "owner", { id: "other", appRole: "owner" }), []);
  assert.deepEqual(editableCrewRoles("worker", "worker", { id: "other", appRole: "worker" }), []);
  assert.deepEqual(editableCrewRoles("admin", "owner", { id: "admin", appRole: "owner" }), []);
  assert.deepEqual(editableCrewRoles("root", "superadmin", { id: "other", appRole: "superadmin" }), []);
});
