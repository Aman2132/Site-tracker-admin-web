"use client";

import { EntityName } from "@/components/domain/EntityName";
import { AlertTriangle, ArrowUpRight, Building2, Loader2, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { TextInput } from "./FormBits";
import { EmptyState } from "./Panel";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { describeFields } from "@/lib/auditLog";
import { formatQuantity } from "@/lib/inventory";
import { allocationProblem, availableToAllocate } from "@/lib/projectInventory";
import { stockDistribution } from "@/lib/stockDistribution";
import { attempt, useLiveStore } from "@/lib/store";
import type { ProjectInventoryItem, Site, SiteInventoryAllocation } from "@/types/domain";

export function ProjectStockDistributionSheet({
  item,
  allocations,
  sites,
  onClose,
}: {
  item: ProjectInventoryItem | null;
  allocations: SiteInventoryAllocation[];
  sites: Site[];
  onClose: () => void;
}) {
  const { allocateProjectStock } = useLiveStore();
  const [search, setSearch] = useState("");
  const [allocatingSiteId, setAllocatingSiteId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const data = item ? stockDistribution(item, allocations, sites) : null;
  const available = item ? availableToAllocate(item) : 0;
  const matching =
    data?.sites.filter((row) =>
      `${row.site?.name ?? "Unknown or removed site"} ${row.site?.code ?? ""}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    ) ?? [];

  const allocate = async (siteId: string, siteName: string) => {
    if (!item || busy) return;
    const parsed = Number(quantity.trim().replace(",", "."));
    const problem = allocationProblem(available, parsed);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await attempt(
      `Allocated ${formatQuantity(parsed)} ${item.unit} ${item.name} to ${siteName}`,
      () => allocateProjectStock({ projectItemId: item.id, siteId, quantity: parsed }),
      {
        targetType: "inventory",
        changes: describeFields([
          { label: "item", value: item.name },
          { label: "quantity", value: `${formatQuantity(parsed)} ${item.unit}` },
          { label: "site", value: siteName },
        ]),
      },
    );
    setBusy(false);
    if (!result) return;
    toast.success(`Allocated ${formatQuantity(parsed)} ${item.unit} to ${siteName}`);
    setQuantity("");
    setAllocatingSiteId(null);
  };

  return (
    <Sheet
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) {
          setSearch("");
          setAllocatingSiteId(null);
          setQuantity("");
          setError(null);
          onClose();
        }
      }}
    >
      <SheetContent style={{ width: "100vw", maxWidth: "42rem", gap: 0 }}>
        <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-14">
          <SheetTitle className="break-words">{item?.name ?? "Project stock"}</SheetTitle>
          <SheetDescription>Stock distribution across this project&apos;s sites.</SheetDescription>
        </SheetHeader>
        {item && data && (
          <>
            <div className="shrink-0 space-y-3 border-b border-border p-5">
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: "Total stock", value: item.quantity },
                  { label: "Allocated", value: data.allocated },
                  { label: "Unallocated", value: data.unallocated },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-xl bg-muted/50 p-3">
                    <p className="text-xs text-muted-foreground">{stat.label}</p>
                    <p className="mt-1 flex flex-wrap items-baseline gap-x-1">
                      <span className={`text-lg font-bold tabular-nums ${stat.value < 0 ? "text-danger" : ""}`}>
                        {formatQuantity(stat.value)}
                      </span>
                      <span className="break-words text-xs text-muted-foreground">{item.unit}</span>
                    </p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {formatQuantity(data.used)} {item.unit} used across sites. Unallocated stock remains in the project
                pool.
              </p>
              {available > 0 && (
                <p className="text-xs text-muted-foreground">
                  Choose a site below and select <span className="font-medium text-foreground">Allocate here</span> to
                  move stock from the project pool.
                </p>
              )}
              {data.totalsDiffer && (
                <p
                  className="flex items-start gap-2 rounded-lg bg-warning-soft p-3 text-xs text-warning-foreground"
                  role="status"
                >
                  <AlertTriangle className="size-4 shrink-0" />
                  Site allocation totals differ from the project&apos;s saved totals (
                  {formatQuantity(item.allocatedQuantity)} allocated, {formatQuantity(item.usedQuantity)} used). The
                  breakdown below shows the site records.
                </p>
              )}
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <TextInput
                  aria-label="Search stock distribution sites"
                  placeholder="Find a site"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5 scrollbar-thin">
              {matching.length ? (
                <ul className="space-y-3" aria-label="Stock distribution by site">
                  {matching.map((row) => (
                    <li key={row.siteId} className="space-y-3 rounded-xl border border-border p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link
                            href={`/sites/${row.siteId}`}
                            className="inline-flex max-w-full items-center gap-1 text-sm font-bold hover:text-primary"
                          >
                            <span className="truncate"><EntityName kind="site">{row.site?.name ?? "Unknown or removed site"}</EntityName></span>
                            <ArrowUpRight className="size-3.5 shrink-0" />
                          </Link>
                          {!row.inProject && (
                            <p className="mt-1 text-xs text-warning">
                              Site is outside this project or no longer exists.
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {row.allocated ? `${row.share}% of stock` : "Not allocated"}
                        </span>
                      </div>
                      <dl className="grid grid-cols-3 gap-2 text-xs">
                        {[
                          { label: "Allocated", value: row.allocated },
                          { label: "Used", value: row.used },
                          { label: "Remaining", value: row.remaining },
                        ].map((stat) => (
                          <div key={stat.label}>
                            <dt className="text-muted-foreground">{stat.label}</dt>
                            <dd className={`mt-1 font-semibold tabular-nums ${stat.value < 0 ? "text-danger" : ""}`}>
                              {formatQuantity(stat.value)} {item.unit}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${Math.min(100, Math.max(0, row.share))}%` }}
                        />
                      </div>
                      {row.remaining < 0 && (
                        <p className="text-xs text-danger">
                          Usage exceeds this site&apos;s allocation by {formatQuantity(-row.remaining)} {item.unit}.
                        </p>
                      )}
                      {row.inProject &&
                        available > 0 &&
                        (allocatingSiteId === row.siteId ? (
                          <form
                            className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void allocate(row.siteId, row.site?.name ?? "site");
                            }}
                          >
                            <label htmlFor={`stock-quantity-${row.siteId}`} className="block text-xs font-semibold">
                              Allocate more to <EntityName kind="site">{row.site?.name ?? "this site"}</EntityName>
                            </label>
                            <div className="flex items-center gap-2">
                              <TextInput
                                id={`stock-quantity-${row.siteId}`}
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="any"
                                autoFocus
                                aria-invalid={Boolean(error)}
                                aria-describedby={error ? `stock-error-${row.siteId}` : undefined}
                                placeholder="Quantity"
                                value={quantity}
                                onChange={(event) => {
                                  setQuantity(event.target.value);
                                  setError(null);
                                }}
                                disabled={busy}
                                className="min-w-0 flex-1"
                              />
                              <span className="shrink-0 text-xs text-muted-foreground">{item.unit}</span>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Up to {formatQuantity(available)} {item.unit} available.
                            </p>
                            {error && (
                              <p id={`stock-error-${row.siteId}`} role="alert" className="text-xs text-danger">
                                {error}
                              </p>
                            )}
                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => {
                                  setAllocatingSiteId(null);
                                  setQuantity("");
                                  setError(null);
                                }}
                                disabled={busy}
                              >
                                Cancel
                              </Button>
                              <Button type="submit" disabled={busy || !quantity.trim()}>
                                {busy && <Loader2 className="size-4 animate-spin" />} Allocate
                              </Button>
                            </div>
                          </form>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Allocate ${item.name} to ${row.site?.name ?? "site"}`}
                            className="cursor-pointer"
                            disabled={busy}
                            onClick={() => {
                              setAllocatingSiteId(row.siteId);
                              setQuantity("");
                              setError(null);
                            }}
                          >
                            <Plus className="size-4" /> Allocate here
                          </Button>
                        ))}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={<Building2 className="size-6" />}
                  title={search ? "No sites match your search" : "No sites in this project"}
                  description={
                    search
                      ? "Try a different site name or code."
                      : "Add a site to this project before allocating stock."
                  }
                />
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
