"use client";

import { Pencil, Trash2 } from "lucide-react";

import { InventoryProgressBar, StockAlertBadge, SupervisorUpdateBadge } from "./ProjectInventoryDialogs";
import { Button } from "@/components/ui/button";
import { formatQuantity } from "@/lib/inventory";
import { availableToAllocate, isSupervisorHighlighted } from "@/lib/projectInventory";
import { cn } from "@/lib/utils";
import type { ProjectInventoryItem } from "@/types/domain";

export function ProjectStockRow({
  item,
  onView,
  onEdit,
  onDelete,
}: {
  item: ProjectInventoryItem;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const available = availableToAllocate(item);
  const highlighted = isSupervisorHighlighted(item);
  return (
    <li
      className={cn(
        "relative space-y-2 rounded-xl py-3.5 transition-colors hover:bg-muted/40",
        highlighted && "-mx-3 rounded-xl bg-warning-soft/35 px-3",
      )}
    >
      <button
        type="button"
        aria-label={`View site distribution for ${item.name}`}
        onClick={() => onView()}
        className="absolute inset-0 cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="sr-only">View site distribution</span>
      </button>
      <div className="pointer-events-none relative flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{item.name}</span>
            <StockAlertBadge total={item.quantity} available={available} outLabel="Fully allocated" />
          </div>
          <div className="text-xs text-muted-foreground">
            {formatQuantity(available)} {item.unit} unallocated · {formatQuantity(item.allocatedQuantity)} allocated ·{" "}
            {formatQuantity(item.usedQuantity)} used
          </div>
          {item.note && <p className="mt-0.5 text-xs text-muted-foreground">{item.note}</p>}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="mr-1 text-right font-semibold tabular-nums">
            {formatQuantity(item.quantity)} <span className="font-normal text-muted-foreground">{item.unit}</span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="pointer-events-auto rounded-lg"
            title="Edit project stock"
            onClick={() => onEdit()}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="pointer-events-auto rounded-lg text-muted-foreground hover:text-danger"
            title="Delete project stock"
            onClick={() => onDelete()}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>
      <div className="pointer-events-none relative">
        <InventoryProgressBar total={item.quantity} used={item.usedQuantity} allocated={item.allocatedQuantity} />
      </div>
      <div className="pointer-events-none relative [&_button]:pointer-events-auto">
        <SupervisorUpdateBadge item={item} collectionName="projectInventory" id={item.id} compact />
      </div>
    </li>
  );
}
