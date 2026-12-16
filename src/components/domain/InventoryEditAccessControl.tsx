"use client";

import { EntityName } from "@/components/domain/EntityName";
import { ArrowRightLeft, Loader2, ShieldCheck, ShieldMinus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { attempt, useLiveStore } from "@/lib/store";
import type { CrewMember, Site } from "@/types/domain";

/** One access button and confirmation flow shared by profiles and site/project drawers. */
export function InventoryEditAccessControl({ person, site }: { person: CrewMember; site: Site }) {
  const { setInventoryEditAccess } = useLiveStore();
  const [pending, setPending] = useState<boolean | null>(null);
  const [requested, setRequested] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const defaultAccess = ["supervisor", "owner", "superadmin"].includes(person.appRole);
  const enabled = defaultAccess || Boolean(person.inventoryEditSiteIds?.includes(site.id));

  if (person.status === "deactivated") return <p className="text-xs text-muted-foreground">Account deactivated</p>;
  if (defaultAccess)
    return (
      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
        <ShieldCheck className="size-4 shrink-0" /> Editing enabled by default
      </p>
    );

  const change = async () => {
    if (pending !== null || requested === null) return;
    const allowed = requested;
    if (allowed === enabled) {
      setRequested(null);
      return;
    }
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
    setRequested(null);
    if (result) toast.success("Inventory access updated");
    else setError("Access was not saved. The current setting has been restored; try again.");
  };

  return (
    <div className="space-y-1.5" aria-busy={pending !== null}>
      <Button
        ref={triggerRef}
        type="button"
        variant="outline"
        aria-label={`Inventory access at ${site.name}: ${enabled ? "can update" : "view only"}. ${enabled ? "Revoke" : "Grant"} editing access`}
        aria-haspopup="dialog"
        disabled={pending !== null}
        onClick={() => setRequested(!enabled)}
        className={`group/access h-9 cursor-pointer gap-2 rounded-full px-3 text-xs shadow-sm transition-[background-color,border-color,box-shadow] hover:shadow-md focus-visible:ring-2 motion-reduce:transition-none ${enabled ? "border-success/30 bg-success-soft text-success hover:border-success/60 hover:bg-success-soft" : "border-border bg-muted/40 text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-primary"}`}
      >
        {pending !== null ? (
          <Loader2 className="size-4 animate-spin" />
        ) : enabled ? (
          <ShieldCheck className="size-4" />
        ) : (
          <ShieldMinus className="size-4" />
        )}
        <span>{pending !== null ? "Saving..." : enabled ? "Can update" : "View only"}</span>
        <ArrowRightLeft className="size-3 opacity-50 group-hover/access:opacity-100" />
      </Button>
      {error && (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      )}
      <Dialog
        open={requested !== null}
        onOpenChange={(open) => {
          if (!open && pending === null) setRequested(null);
        }}
      >
        <DialogContent
          initialFocus={cancelRef}
          finalFocus={triggerRef}
          showCloseButton={pending === null}
          className="sm:max-w-md"
        >
          <DialogTitle>
            {requested ? "Grant inventory editing access?" : "Revoke inventory editing access?"}
          </DialogTitle>
          <DialogDescription>
            {requested ? (
              <>
                Allow <strong>{person.name}</strong> to record inventory usage and attach photos at{" "}
                <strong><EntityName kind="site">{site.name}</EntityName></strong>?
              </>
            ) : (
              <>
                Remove <strong>{person.name}&apos;s</strong> inventory editing access at <strong><EntityName kind="site">{site.name}</EntityName></strong>?
                They can still view this site&apos;s inventory.
              </>
            )}
          </DialogDescription>
          <p className="text-xs text-muted-foreground">
            This change applies only to this site. Access at other sites stays as configured.
          </p>
          <div className="flex justify-end gap-2">
            <Button ref={cancelRef} variant="outline" disabled={pending !== null} onClick={() => setRequested(null)}>
              Cancel
            </Button>
            <Button
              variant={requested ? "default" : "destructive"}
              disabled={pending !== null}
              onClick={() => void change()}
            >
              {pending !== null && <Loader2 className="size-4 animate-spin" />}
              {pending !== null ? "Saving..." : requested ? "Grant access" : "Revoke access"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
