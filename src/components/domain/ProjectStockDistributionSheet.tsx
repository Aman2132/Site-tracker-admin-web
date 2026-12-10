"use client";

import { AlertTriangle, ArrowUpRight, Building2, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { TextInput } from "./FormBits";
import { EmptyState } from "./Panel";

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatQuantity } from "@/lib/inventory";
import { stockDistribution } from "@/lib/stockDistribution";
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
  const [search, setSearch] = useState("");
  const data = item ? stockDistribution(item, allocations, sites) : null;
  const matching =
    data?.sites.filter((row) =>
      `${row.site?.name ?? "Unknown or removed site"} ${row.site?.code ?? ""}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    ) ?? [];
  return (
    <Sheet
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) {
          setSearch("");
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
                    <p className={`mt-1 text-lg font-bold tabular-nums ${stat.value < 0 ? "text-danger" : ""}`}>
                      {formatQuantity(stat.value)}
                    </p>
                    <p className="break-words text-xs text-muted-foreground">{item.unit}</p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {formatQuantity(data.used)} {item.unit} used across sites. Unallocated stock remains in the project
                pool.
              </p>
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
                            <span className="truncate">{row.site?.name ?? "Unknown or removed site"}</span>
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
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={<Building2 className="size-6" />}
                  title={search ? "No sites match your search" : "No site allocations yet"}
                  description={
                    search
                      ? "Try a different site name or code."
                      : "This stock is still in the project pool. Allocate it to a site to see the breakdown here."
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
