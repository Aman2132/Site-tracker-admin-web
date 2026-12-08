"use client";

import { useEffect, useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChoiceChip, Field, TextInput } from "./FormBits";
import { attempt, useLiveStore } from "@/lib/store";
import { describeChanges } from "@/lib/auditLog";
import { getCrewContact } from "@/lib/admin";
import type { CrewMember } from "@/types/domain";

interface EditCrewDialogProps {
  person: CrewMember | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditCrewDialog({ person, open, onOpenChange }: EditCrewDialogProps) {
  if (!person) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-[480px]">
        <EditCrewForm key={`${person.id}:${open}`} person={person} open={open} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function EditCrewForm({
  person,
  open,
  onClose,
}: {
  person: CrewMember;
  open: boolean;
  onClose: () => void;
}) {
  const { updatePersonDetails, setAppRole } = useLiveStore();
  const [jobTitle, setJobTitle] = useState(person.jobTitle || "");
  const [team, setTeam] = useState(person.team || "");
  const [emailDraft, setEmailDraft] = useState<string>();
  const [phoneDraft, setPhoneDraft] = useState<string>();
  const [accountContact, setAccountContact] = useState<{ email: string; phone: string } | false>();
  const canToggleSupervisor = person.appRole === "worker" || person.appRole === "supervisor";
  const [appRole, setLocalAppRole] = useState<"worker" | "supervisor">(
    person.appRole === "supervisor" ? "supervisor" : "worker"
  );
  const [busy, setBusy] = useState(false);

  const needsContact = !person.email || !person.phone;
  const loadingContact = needsContact && accountContact === undefined;
  const savedEmail = person.email || (accountContact || undefined)?.email || "";
  const savedPhone = person.phone || (accountContact || undefined)?.phone || "";
  const email = emailDraft ?? savedEmail;
  const phone = phoneDraft ?? savedPhone;

  useEffect(() => {
    if (!open || !needsContact) return;
    const request = new AbortController();
    getCrewContact(person.id, request.signal).then(
      contact => { if (!request.signal.aborted) setAccountContact(contact); },
      () => { if (!request.signal.aborted) setAccountContact(false); }
    );
    return () => request.abort();
  }, [open, needsContact, person.id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);

    const roleChanged = canToggleSupervisor && appRole !== person.appRole;
    const changes = describeChanges([
      { label: "role", before: person.jobTitle, after: jobTitle.trim() },
      { label: "team", before: person.team, after: team.trim() },
      { label: "email", before: savedEmail, after: emailDraft?.trim() ?? savedEmail },
      { label: "phone", before: savedPhone, after: phoneDraft?.trim() ?? savedPhone },
      ...(roleChanged ? [{ label: "app role", before: person.appRole, after: appRole }] : []),
    ]);

    const success = await attempt(
      "Updating crew details",
      async () => {
        await updatePersonDetails(person.id, {
          role: jobTitle.trim(),
          team: team.trim(),
          ...(emailDraft !== undefined && email.trim() !== savedEmail ? { email: email.trim() } : {}),
          ...(phoneDraft !== undefined && phone.trim() !== savedPhone ? { phone: phone.trim() } : {}),
        });
        if (roleChanged) {
          await setAppRole(person.id, appRole);
        }
      },
      { targetType: "person", targetId: person.id, changes }
    );
    setBusy(false);

    if (success) {
      toast.success("Crew details updated", {
        description: roleChanged
          ? `${person.name} is now a ${appRole === "supervisor" ? "Supervisor" : "Worker"}.`
          : `Updated contact info and details for ${person.name}.`,
      });
      onClose();
    }
  };

  return (
    <>
        <DialogHeader className="border-b border-border p-6">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-primary">
              <Pencil className="size-5" />
            </span>
            <div>
              <DialogTitle className="text-lg font-semibold">Edit {person.name}</DialogTitle>
              <DialogDescription>Update contact information, job title, team, and app access.</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={save}>
          <div className="space-y-4 p-6">
            <Field label="Email address" htmlFor="edit-crew-email" hint="Contact email for notifications and set-password invites">
              <TextInput
                id="edit-crew-email"
                type="email"
                placeholder={loadingContact && !person.email ? "Loading email…" : "name@company.com"}
                disabled={loadingContact && !person.email}
                value={email}
                onChange={e => setEmailDraft(e.target.value)}
              />
            </Field>

            <Field label="Phone number" htmlFor="edit-crew-phone" hint="Mobile contact number">
              <TextInput
                id="edit-crew-phone"
                type="tel"
                placeholder={loadingContact && !person.phone ? "Loading phone number…" : "+977 98xxx xxxxx"}
                disabled={loadingContact && !person.phone}
                value={phone}
                onChange={e => setPhoneDraft(e.target.value)}
              />
            </Field>
            {needsContact && accountContact === false && (
              <p role="status" className="text-sm text-muted-foreground">Could not check for contact details on the sign-in account.</p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field label="Job title" htmlFor="edit-crew-job">
                <TextInput
                  id="edit-crew-job"
                  placeholder="e.g. Mason, Helper"
                  value={jobTitle}
                  onChange={e => setJobTitle(e.target.value)}
                />
              </Field>

              <Field label="Team" htmlFor="edit-crew-team">
                <TextInput
                  id="edit-crew-team"
                  placeholder="e.g. Crew A"
                  value={team}
                  onChange={e => setTeam(e.target.value)}
                />
              </Field>
            </div>

            {canToggleSupervisor && (
              <Field
                label="App access role"
                hint="Supervisors get the Inventory tab in the Android app and can update site stock."
              >
                <div className="flex flex-wrap gap-2">
                  <ChoiceChip selected={appRole === "worker"} onClick={() => setLocalAppRole("worker")}>
                    Worker (no inventory)
                  </ChoiceChip>
                  <ChoiceChip selected={appRole === "supervisor"} onClick={() => setLocalAppRole("supervisor")}>
                    Supervisor (inventory access)
                  </ChoiceChip>
                </div>
              </Field>
            )}
          </div>

          <DialogFooter className="flex-row border-t border-border p-6">
            <Button type="button" variant="outline" size="lg" className="flex-1 rounded-xl" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="lg" className="flex-1 rounded-xl" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
    </>
  );
}
