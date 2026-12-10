"use client";

import { Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { attempt, useLiveStore } from "@/lib/store";
import type { CrewMember, Site } from "@/types/domain";

/** Key this control by person and site so an in-flight save cannot affect another scope. */
export function InventoryEditAccessControl({ person, site }: { person: CrewMember; site: Site }) {
  const { setInventoryEditAccess } = useLiveStore();
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const defaultAccess = ["supervisor", "owner", "superadmin"].includes(person.appRole);
  const enabled = defaultAccess || Boolean(person.inventoryEditSiteIds?.includes(site.id));

  if (person.status === "deactivated")
    return (
      <p className="text-xs text-muted-foreground">This account is deactivated. Inventory updates are disabled.</p>
    );
  if (defaultAccess)
    return (
      <p className="inline-flex items-center gap-2 text-xs font-medium text-success">
        <ShieldCheck className="size-4 shrink-0" />
        Editing enabled by default at {site.name}
      </p>
    );

  const change = async (allowed: boolean) => {
    if (pending !== null) return;
    setPending(allowed);
    setError(null);
    const result = await attempt(
      `${allowed ? "Granting" : "Revoking"} inventory editing access for ${person.name}`,
      () => setInventoryEditAccess(person.id, site.id, allowed),
      {
        targetType: "person",
        targetId: person.id,
        changes: `${site.name}: inventory editing ${allowed ? "granted" : "revoked"}`,
      },
    );
    setPending(null);
    if (result) toast.success("Inventory access updated");
    else setError("Access was not saved. The current setting has been restored; try again.");
  };

  return (
    <div className="space-y-2" aria-busy={pending !== null}>
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary"
          checked={pending ?? enabled}
          disabled={pending !== null}
          onChange={(event) => void change(event.target.checked)}
        />
        <span>
          Can update inventory at <strong>{site.name}</strong>
        </span>
      </label>
      {pending !== null && (
        <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-3 animate-spin" />
          Saving…
        </p>
      )}
      {error && (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
