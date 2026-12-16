import type { AppRole, CrewMember } from "../types/domain.ts";

export type AssignableRole = Exclude<AppRole, "superadmin">;
export function editableCrewRoles(
  actorId: string,
  actorRole: AppRole,
  person: Pick<CrewMember, "id" | "appRole">,
): AssignableRole[] {
  if (actorId === person.id || person.appRole === "superadmin") return [];
  if (actorRole === "superadmin") return ["worker", "supervisor", "owner"];
  return actorRole === "owner" && (person.appRole === "worker" || person.appRole === "supervisor")
    ? ["worker", "supervisor"]
    : [];
}
