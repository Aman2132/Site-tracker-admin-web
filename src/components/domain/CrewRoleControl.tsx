"use client";

import { Loader2, UserCog } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useAdmin } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { editableCrewRoles, type AssignableRole } from "@/lib/crewRoles";
import { roleLabel } from "@/lib/format";
import { attempt, useLiveStore } from "@/lib/store";
import type { CrewMember } from "@/types/domain";

const descriptions = {
  worker: "View assigned inventory; editing can be granted per site.",
  supervisor: "Update inventory at all assigned sites by default.",
  owner: "Admin access to the dashboard, crew, projects and site management.",
};
export function CrewRoleControl({ person }: { person: CrewMember }) {
  const actor = useAdmin();
  const { setAppRole } = useLiveStore();
  const roles = editableCrewRoles(actor.uid, actor.profile.appRole, person);
  const [next, setNext] = useState<AssignableRole>(person.appRole === "superadmin" ? "worker" : person.appRole);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!roles.length) return null;
  const save = async () => {
    if (busy || !roles.includes(next) || next === person.appRole) return;
    setBusy(true);
    const result = await attempt(`Changing role for ${person.name}`, () => setAppRole(person.id, next), {
      targetType: "person",
      targetId: person.id,
      changes: `${roleLabel(person.appRole)} to ${roleLabel(next)}`,
    });
    setBusy(false);
    if (result) {
      toast.success(`${person.name} is now ${roleLabel(next)}`);
      setOpen(false);
    }
  };
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="cursor-pointer rounded-xl"
        onClick={() => {
          setNext(person.appRole as AssignableRole);
          setOpen(true);
        }}
      >
        <UserCog /> Change role
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
          <DialogTitle>Change role for {person.name}</DialogTitle>
          <DialogDescription>
            Current role: {roleLabel(person.appRole)}. Review the access below, then confirm.
          </DialogDescription>
          <fieldset disabled={busy} className="space-y-2">
            <legend className="sr-only">App access role</legend>
            {roles.map((role) => (
              <label
                key={role}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${next === role ? "border-primary bg-primary/5" : "border-border hover:bg-muted"}`}
              >
                <input
                  type="radio"
                  name={`crew-role-${person.id}`}
                  checked={next === role}
                  onChange={() => setNext(role)}
                  className="mt-1 accent-primary"
                />
                <span>
                  <span className="block text-sm font-bold">{roleLabel(role)}</span>
                  <span className="text-xs text-muted-foreground">{descriptions[role]}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <p className="text-xs text-muted-foreground">
            Site assignments stay the same. Supervisor and Admin roles include default inventory editing at assigned
            sites.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy || next === person.appRole || !roles.includes(next)} onClick={() => void save()}>
              {busy && <Loader2 className="animate-spin" />}Confirm role change
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
