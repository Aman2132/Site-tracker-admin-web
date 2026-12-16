"use client";

import { EntityName } from "@/components/domain/EntityName";
import { Building2, ChevronDown, ChevronLeft, ChevronRight, Search, Users } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";

import { AssignedPersonRow } from "./AssignedPersonRow";
import { TextInput } from "./FormBits";
import { EmptyState } from "./Panel";
import { PersonAvatar } from "./PersonAvatar";

import { useAdmin } from "@/components/auth/AuthProvider";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  ASSIGNED_PEOPLE_PAGE_SIZES,
  assignedPeople,
  filterAssignedPeople,
  paginateAssignedPeople,
} from "@/lib/assignedPeople";
import { plural } from "@/lib/format";
import { isOnShift } from "@/lib/insights";
import { useCrewDrawerView } from "@/lib/useCrewDrawerView";
import { cn } from "@/lib/utils";
import type { CrewMember, Site } from "@/types/domain";

interface Props {
  people: CrewMember[];
  sites: Site[];
  scopeId: string;
  scopeName: string;
  project?: boolean;
  onManage?: () => void;
  hoursToday?: (personId: string) => number;
  className?: string;
}

/** Compact page summary; the complete roster and site permissions live in one drawer. */
export function AssignedPeoplePanel({
  people,
  sites,
  scopeId,
  scopeName,
  project = false,
  onManage,
  hoursToday,
  className,
}: Props) {
  const { uid } = useAdmin();
  const [view, update] = useCrewDrawerView(`${uid}:${scopeId}`);
  const { search, siteFilter, pageSize, requestedPage, expandedPersonId } = view;
  const reset = { requestedPage: { key: "", page: 1 }, expandedPersonId: null };
  const clearFilters = () => update({ search: "", siteFilter: "", ...reset });
  const rows = useMemo(() => assignedPeople(people, sites), [people, sites]);
  const selectedSite = sites.find((site) => site.id === siteFilter);
  const effectiveFilter = selectedSite?.id ?? "";
  const permissionSite = project ? selectedSite : sites[0];
  const scoped = filterAssignedPeople(rows, effectiveFilter, "");
  const visible = filterAssignedPeople(rows, effectiveFilter, search);
  const pageKey = JSON.stringify([effectiveFilter, search, pageSize, visible.map((row) => row.person.id)]);
  const pagination = paginateAssignedPeople(visible, requestedPage.key === pageKey ? requestedPage.page : 1, pageSize);
  const checkedIn = rows.filter(
    (row) => isOnShift(row.person) && row.sites.some((site) => site.id === row.person.currentSiteId),
  ).length;
  const counts = new Map(
    sites.map((site) => [
      site.id,
      rows.filter((row) => row.sites.some((assignment) => assignment.id === site.id)).length,
    ]),
  );

  return (
    <Sheet open={view.open} onOpenChange={(open) => update({ open })}>
      <section className={cn("surface overflow-hidden rounded-2xl", className)} aria-label="Assigned people summary">
        <h2 className="sr-only">Assigned people</h2>
        <SheetTrigger
          render={
            <button
              type="button"
              aria-label="View crew"
              className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left outline-none transition-[background-color,box-shadow,transform] duration-150 hover:bg-accent/50 hover:shadow-md hover:ring-1 hover:ring-inset hover:ring-primary/30 motion-safe:active:scale-[0.995] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transform-none motion-reduce:transition-none sm:px-5"
            />
          }
        >
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex shrink-0 -space-x-2" aria-hidden="true">
              {rows.length ? (
                rows.slice(0, 3).map((row) => <PersonAvatar key={row.person.id} person={row.person} size="xs" />)
              ) : (
                <Users className="size-6 text-muted-foreground" />
              )}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-bold">Assigned people</span>
              <span className="block text-xs text-muted-foreground">
                {rows.length} assigned{project ? ` across ${plural(sites.length, "site")}` : ""}
                {" \u00b7 "}
                {checkedIn} checked in
              </span>
            </span>
          </span>
          <span
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "rounded-xl group-hover:border-primary/40 group-hover:bg-primary/10 group-hover:text-primary",
            })}
          >
            <Users className="size-4" />
            View crew
          </span>
        </SheetTrigger>
      </section>

      <SheetContent style={{ width: "100vw", maxWidth: "40rem", gap: 0 }}>
        <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-14">
          <SheetTitle>Crew at <EntityName kind={project ? "project" : "site"}>{scopeName}</EntityName></SheetTitle>
          <SheetDescription>
            {plural(rows.length, "person", "people")} assigned
            {project ? ` across ${plural(sites.length, "site")}` : " to this site"}. Click a name for the full profile.
            Click anywhere else on a row for quick details and inventory access.
          </SheetDescription>
          {onManage && (
            <Button
              variant="outline"
              size="sm"
              className="mt-3 self-start"
              onClick={() => {
                update({ open: false });
                onManage();
              }}
            >
              Manage assignments
            </Button>
          )}
        </SheetHeader>
        <div className="shrink-0 space-y-3 border-b border-border px-5 py-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <TextInput
                aria-label="Search assigned people"
                placeholder="Search name, job title or team"
                className="pl-9"
                value={search}
                onChange={(event) => update({ search: event.target.value, ...reset })}
              />
            </div>
            {project && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="outline"
                      className="justify-between rounded-xl sm:max-w-60"
                      aria-label="Filter assigned people by site"
                    />
                  }
                >
                  <Building2 className="size-4 shrink-0" />
                  <span className="truncate">{selectedSite?.name ?? "All sites"}</span>
                  <ChevronDown className="size-4 shrink-0" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
                  <DropdownMenuRadioGroup
                    value={effectiveFilter}
                    onValueChange={(value) => update({ siteFilter: value, ...reset })}
                  >
                    <DropdownMenuRadioItem value="">
                      All sites {"\u00b7"} {plural(rows.length, "person", "people")}
                    </DropdownMenuRadioItem>
                    {[...sites]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((site) => (
                        <DropdownMenuRadioItem key={site.id} value={site.id}>
                          <span className="min-w-0 truncate"><EntityName kind="site">{site.name}</EntityName></span>
                          <span className="ml-auto text-xs text-muted-foreground">{counts.get(site.id)}</span>
                        </DropdownMenuRadioItem>
                      ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          {project && !permissionSite && (
            <p className="text-xs text-muted-foreground">
              All sites shows assignments. Choose a site to manage its inventory permissions.
            </p>
          )}
          <div
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
            aria-live="polite"
          >
            <span>
              {visible.length
                ? `Showing ${pagination.start}-${pagination.end} of ${visible.length} people`
                : "No matching people"}
              {selectedSite ? <> at <EntityName kind="site">{selectedSite.name}</EntityName></> : ""}
            </span>
            {(search || effectiveFilter) && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        </div>
        <div key={`${pageKey}:${pagination.page}`} className="min-h-0 flex-1 overflow-y-auto px-3 scrollbar-thin">
          {visible.length ? (
            <ul className="divide-y divide-border" aria-label="Assigned people">
              {pagination.items.map((row) => (
                <AssignedPersonRow
                  key={row.person.id}
                  row={row}
                  permissionSite={permissionSite}
                  hours={hoursToday?.(row.person.id)}
                  expanded={expandedPersonId === row.person.id}
                  onToggle={() =>
                    update({ expandedPersonId: expandedPersonId === row.person.id ? null : row.person.id })
                  }
                />
              ))}
            </ul>
          ) : (
            <div className="py-5">
              <EmptyState
                icon={<Users className="size-6" />}
                title={
                  selectedSite && !scoped.length
                    ? `No people assigned to ${selectedSite.name}`
                    : rows.length
                      ? "No people match these filters"
                      : "No assigned people yet"
                }
                description={
                  rows.length
                    ? "Choose another site or clear the search."
                    : project
                      ? "Assign people to the project's sites to see them here."
                      : "Use Manage assignments to add people to this site."
                }
                action={
                  selectedSite && !scoped.length ? (
                    <Link href={`/sites/${selectedSite.id}`} className={buttonVariants({ variant: "outline" })}>
                      Open site
                    </Link>
                  ) : search || effectiveFilter ? (
                    <Button variant="outline" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            </div>
          )}
        </div>
        {visible.length > 0 && (
          <SheetFooter className="shrink-0 flex-row flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Per page
              <select
                value={pageSize}
                onChange={(event) => update({ pageSize: Number(event.target.value), ...reset })}
                className="h-9 rounded-lg border border-input bg-card px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ASSIGNED_PEOPLE_PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Previous page of assigned people"
                disabled={pagination.page === 1}
                onClick={() =>
                  update({ requestedPage: { key: pageKey, page: pagination.page - 1 }, expandedPersonId: null })
                }
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="text-xs text-muted-foreground" aria-live="polite">
                Page {pagination.page} of {pagination.pageCount}
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Next page of assigned people"
                disabled={pagination.page === pagination.pageCount}
                onClick={() =>
                  update({ requestedPage: { key: pageKey, page: pagination.page + 1 }, expandedPersonId: null })
                }
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
