"use client";

import { describeChanges } from "@/lib/auditLog";
import { ClipboardCheck, HardHat, Loader2, ShieldCheck, UserCog } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useAdmin } from "@/components/auth/AuthProvider";
import { SuperadminOnly } from "@/components/auth/AuthGate";
import { SelectCard } from "@/components/domain/FormBits";
import { PageHeader } from "@/components/domain/PageHeader";
import { PersonAvatar } from "@/components/domain/PersonAvatar";
import { StatusChip } from "@/components/domain/StatusDot";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { roleLabel } from "@/lib/format";
import { attempt, useLiveStore } from "@/lib/store";

import type { CrewMember } from "@/types/domain";

const ROLE_ORDER = { superadmin: 0, owner: 1, supervisor: 2, worker: 3 } as const;
type AssignableRole = "owner" | "supervisor" | "worker";

export function AdminsView() {
  return (
    <SuperadminOnly>
      <Admins />
    </SuperadminOnly>
  );
}

function Admins() {
  const { crew, setAppRole } = useLiveStore();
  const me = useAdmin().uid;
  const [pending, setPending] = useState<CrewMember | null>(null);
  const [nextRole, setNextRole] = useState<AssignableRole>("worker");
  const [busy, setBusy] = useState(false);

  const rows = useMemo(
    () => [...crew].sort((a, b) => ROLE_ORDER[a.appRole] - ROLE_ORDER[b.appRole] || a.name.localeCompare(b.name)),
    [crew]
  );

  const openRoleDialog = (person: CrewMember) => {
    setPending(person);
    setNextRole(person.appRole === "owner" ? "owner" : person.appRole === "supervisor" ? "supervisor" : "worker");
  };

  const confirm = async () => {
    if (!pending || nextRole === pending.appRole) {
      setPending(null);
      return;
    }
    setBusy(true);
    const done = await attempt(`Changing role for ${pending.name}`, () => setAppRole(pending.id, nextRole), {
      targetType: "person",
      targetId: pending.id,
      changes: describeChanges([{ label: "role", before: roleLabel(pending.appRole), after: roleLabel(nextRole) }]),
    });
    setBusy(false);
    if (!done) return;
    toast.success(`${pending.name} is now ${roleLabel(nextRole)}`, {
      description: "Mobile role updates arrive live. Dashboard access is checked on sign-in.",
    });
    setPending(null);
  };

  return (
    <>
      <PageHeader title="Roles & Access" description="Manage who has Admin, Supervisor, or Worker access. Only you can grant Admin." />

      <div className="surface overflow-hidden rounded-2xl">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-bold tracking-wide text-muted-foreground uppercase">
                <th className="px-5 py-3.5">Person</th>
                <th className="px-3 py-3.5">Role</th>
                <th className="px-3 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Access</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(p => {
                const locked = p.id === me || p.appRole === "superadmin";
                return (
                  <tr key={p.id} className="border-b border-border/70 last:border-0">
                    <td className="px-5 py-3">
                      <Link href={`/crew/${p.id}`} className="group flex items-center gap-3">
                        <PersonAvatar person={p} size="md" />
                        <div className="min-w-0">
                          <div className="truncate font-bold group-hover:text-primary">{p.name}</div>
                          <div className="truncate text-xs text-muted-foreground">{p.email || p.jobTitle}</div>
                        </div>
                      </Link>
                    </td>
                    <td className="px-3 py-3 font-semibold">{roleLabel(p.appRole)}</td>
                    <td className="px-3 py-3">
                      <StatusChip status={p.status} since={p.lastSeenAt} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Button
                        variant={p.appRole === "worker" ? "outline" : "ghost"}
                        size="sm"
                        className="rounded-lg"
                        disabled={locked}
                        title={locked ? "The superadmin role can't be changed here." : undefined}
                        onClick={() => openRoleDialog(p)}
                      >
                        <UserCog /> Change role
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={pending != null} onOpenChange={open => !open && !busy && setPending(null)}>
        <DialogContent className="rounded-xl p-6 sm:max-w-[480px]">
          <DialogTitle className="text-lg font-semibold">Change role for {pending?.name}</DialogTitle>
          <DialogDescription>
            Choose what this person can access in the Android app and dashboard.
          </DialogDescription>
          <div className="mt-2 grid gap-2.5">
            <SelectCard selected={nextRole === "worker"} onClick={() => setNextRole("worker")} className="p-3.5">
              <div className="flex items-center gap-2.5">
                <HardHat className="size-4 text-warning" />
                <div>
                  <div className="font-bold">Worker</div>
                  <div className="text-xs text-muted-foreground">Check-in, location, geotagged photos. View assigned inventory; editing can be granted per site.</div>
                </div>
              </div>
            </SelectCard>
            <SelectCard selected={nextRole === "supervisor"} onClick={() => setNextRole("supervisor")} className="p-3.5">
              <div className="flex items-center gap-2.5">
                <ClipboardCheck className="size-4 text-success" />
                <div>
                  <div className="font-bold">Supervisor</div>
                  <div className="text-xs text-muted-foreground">Worker tools plus the Android Inventory tab to update site stock.</div>
                </div>
              </div>
            </SelectCard>
            <SelectCard selected={nextRole === "owner"} onClick={() => setNextRole("owner")} className="p-3.5">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="size-4 text-primary" />
                <div>
                  <div className="font-bold">Admin</div>
                  <div className="text-xs text-muted-foreground">Full dashboard access, live crew map, and site/stock management.</div>
                </div>
              </div>
            </SelectCard>
          </div>
          <div className="mt-2 flex gap-2">
            <Button variant="outline" size="lg" className="flex-1 rounded-lg" onClick={() => setPending(null)} disabled={busy}>
              Cancel
            </Button>
            <Button size="lg" className="flex-1 rounded-lg" onClick={confirm} disabled={busy || nextRole === pending?.appRole}>
              {busy && <Loader2 className="animate-spin" />} Save role
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
