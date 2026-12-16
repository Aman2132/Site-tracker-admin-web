"use client";
import { Sparkles } from "lucide-react";
import { isSupervisorHighlighted } from "@/lib/projectInventory";
import { useLiveStore } from "@/lib/store";

export function InventoryReviewNotice({
  siteId,
  projectId,
  compact = false,
}: {
  siteId?: string;
  projectId?: string;
  compact?: boolean;
}) {
  const { sites, siteInventory, projectInventory, inventory } = useLiveStore();
  const ids = new Set(
    siteId ? [siteId] : sites.filter((s) => !projectId || s.projectId === projectId).map((s) => s.id),
  );
  const count = [
    ...siteInventory.filter((i) => ids.has(i.siteId)),
    ...inventory.filter((i) => ids.has(i.siteId)),
    ...(projectId ? projectInventory.filter((i) => i.projectId === projectId) : []),
  ].filter(isSupervisorHighlighted).length;
  if (!count) return null;
  return (
    <span
      role="status"
      className={
        compact
          ? "mt-2 inline-flex items-center gap-1.5 rounded-full border border-field-update/30 bg-field-update-soft px-2 py-1 text-xs font-semibold text-field-update"
          : "mb-5 flex items-center gap-2 rounded-xl border border-field-update/40 bg-field-update-soft px-4 py-3 text-sm text-field-update"
      }
    >
      <Sparkles className="size-4 shrink-0" />
      {count} {count === 1 ? "on-site update" : "on-site updates"}
    </span>
  );
}
