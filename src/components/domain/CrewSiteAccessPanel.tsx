"use client";

import { EntityName } from "@/components/domain/EntityName";
import { ArrowUpRight, Building2, Search, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { TextInput } from "./FormBits";
import { InventoryEditAccessControl } from "./InventoryEditAccessControl";
import { Panel } from "./Panel";
import { SiteCheckInBadge } from "./SiteCheckInBadge";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { CrewMember, Site } from "@/types/domain";

const PAGE_SIZE = 5;

/** Assignments and independent per-site grants stay together on the full profile. */
export function CrewSiteAccessPanel({
  person,
  sites,
  currentSite,
  lastCheckedInSiteId,
  onAssign,
}: {
  person: CrewMember;
  sites: Site[];
  currentSite: Site | undefined;
  lastCheckedInSiteId: string | undefined;
  onAssign: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [requestedPage, setPage] = useState(1);
  const matching = sites.filter((site) =>
    `${site.name} ${site.code}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pages);
  const start = (page - 1) * PAGE_SIZE;
  const visible = matching.slice(start, start + PAGE_SIZE);

  const defaultAccess = ["supervisor", "owner", "superadmin"].includes(person.appRole);
  const editors =
    person.status === "deactivated"
      ? 0
      : sites.filter((site) => defaultAccess || person.inventoryEditSiteIds?.includes(site.id)).length;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <Panel
        title="Sites & inventory access"
        description={`${sites.length} assigned ${sites.length === 1 ? "site" : "sites"} / Can update at ${editors}`}
        action={
          <SheetTrigger render={<Button variant="outline" className="cursor-pointer rounded-full" />}>
            <ShieldCheck className="size-4" /> Manage access
          </SheetTrigger>
        }
        bodyClassName="py-3"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {currentSite ? (
            <>
              <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
              <span>Checked in at</span>
              <Link
                href={`/sites/${currentSite.id}`}
                className="font-semibold text-foreground hover:text-primary hover:underline"
              >
                <EntityName kind="site">{currentSite.name}</EntityName>
              </Link>
              {person.paused && <span>(sharing paused)</span>}
            </>
          ) : (
            <span>Not currently checked in</span>
          )}
        </div>
      </Panel>
      <SheetContent style={{ width: "100vw", maxWidth: "36rem", gap: 0 }}>
        <SheetHeader className="shrink-0 border-b border-border p-5 pr-14">
          <SheetTitle>Sites & inventory access</SheetTitle>
          <SheetDescription>{person.name}: Manage editing independently for each assigned site.</SheetDescription>
          <Button
            variant="outline"
            size="sm"
            className="mt-2 self-start rounded-full"
            onClick={() => {
              setOpen(false);
              onAssign();
            }}
          >
            Assign sites
          </Button>
        </SheetHeader>
        <div className="shrink-0 border-b border-border p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              aria-label="Search assigned sites"
              placeholder="Find a site by name or code"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 scrollbar-thin">
          {sites.length ? (
            <>
              <ul className="divide-y divide-border" aria-label="Site inventory permissions">
                {visible.map((site) => (
                  <li key={site.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1 basis-40">
                      <Link
                        href={`/sites/${site.id}`}
                        className="group flex min-w-0 cursor-pointer items-center gap-2 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Building2 className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 truncate text-sm font-semibold group-hover:text-primary group-hover:underline">
                          {site.name}
                        </span>
                        <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2 pl-6">
                        <span className="text-xs text-muted-foreground">{site.code}</span>
                        <SiteCheckInBadge
                          current={site.id === currentSite?.id}
                          previous={site.id === lastCheckedInSiteId}
                        />
                      </div>
                    </div>
                    <InventoryEditAccessControl key={`${person.id}:${site.id}`} person={person} site={site} />
                  </li>
                ))}
              </ul>
              {!matching.length && (
                <p className="py-6 text-sm text-muted-foreground">No assigned sites match your search.</p>
              )}
            </>
          ) : (
            <p className="py-6 text-sm text-muted-foreground">
              Assign this person to a site to manage inventory editing access.
            </p>
          )}
        </div>
        <div className="shrink-0 space-y-3 border-t border-border p-4">
          {matching.length > PAGE_SIZE && (
            <nav className="flex flex-wrap items-center justify-between gap-2" aria-label="Assigned sites pagination">
              <p className="text-xs text-muted-foreground">
                {start + 1} to {Math.min(start + PAGE_SIZE, matching.length)} of {matching.length}
              </p>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <span className="text-xs text-muted-foreground">
                  {page} / {pages}
                </span>
                <Button variant="outline" size="sm" disabled={page === pages} onClick={() => setPage(page + 1)}>
                  Next
                </Button>
              </div>
            </nav>
          )}
          <p className="text-xs text-muted-foreground">
            Select an access button to review and confirm a change. Assigned people can always view inventory.
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
