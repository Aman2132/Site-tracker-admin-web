"use client";

import { EntityName } from "@/components/domain/EntityName";
import { ChevronDown, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useId } from "react";

import { InventoryEditAccessControl } from "./InventoryEditAccessControl";
import { PersonAvatar } from "./PersonAvatar";
import { StatusChip } from "./StatusDot";

import { buttonVariants } from "@/components/ui/button";
import type { AssignedPerson } from "@/lib/assignedPeople";
import { formatHours, roleLabel } from "@/lib/format";
import { isOnShift } from "@/lib/insights";
import type { Site } from "@/types/domain";

export function AssignedPersonRow({
  row,
  permissionSite,
  expanded,
  onToggle,
  hours = 0,
}: {
  row: AssignedPerson;
  permissionSite: Site | undefined;
  expanded: boolean;
  onToggle: () => void;
  hours?: number;
}) {
  const detailsId = useId();
  const { person, sites } = row;
  const currentSite = isOnShift(person) ? sites.find((site) => site.id === person.currentSiteId) : undefined;
  return (
    <li className="py-1">
      <div
        className={`group relative flex w-full cursor-pointer items-center rounded-xl px-2 py-3 transition-[background-color,box-shadow] duration-150 hover:bg-accent/50 hover:shadow-sm hover:ring-1 hover:ring-primary/20 motion-reduce:transition-none ${expanded ? "bg-muted/50" : ""}`}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={detailsId}
          aria-label={`${expanded ? "Hide quick details" : "Quick details"} for ${person.name}`}
          className="absolute inset-0 cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="pointer-events-none relative flex w-full items-center gap-3">
          <span className="shrink-0 transition-transform duration-150 motion-safe:group-hover:scale-105 motion-reduce:transform-none">
            <PersonAvatar person={person} size="sm" />
          </span>
          <span className="min-w-0 flex-1">
            <Link
              href={`/crew/${person.id}`}
              className="pointer-events-auto inline-block max-w-full cursor-pointer truncate rounded-sm align-top text-sm font-bold outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {person.name}
            </Link>
            <span className="block truncate text-xs text-muted-foreground">
              {person.jobTitle || roleLabel(person.appRole)}
            </span>
          </span>
          <StatusChip status={person.status} since={person.lastSeenAt} className="text-[10px]" />
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-2 text-xs font-medium text-muted-foreground transition-colors group-hover:text-primary motion-reduce:transition-none">
            Quick details
            <ChevronDown className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
          </span>
        </div>
      </div>
      {expanded && (
        <div id={detailsId} className="mb-3 space-y-4 rounded-xl border border-border bg-muted/30 p-4">
          <dl className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <dt className="text-muted-foreground">App role</dt>
              <dd className="mt-0.5 font-medium">{roleLabel(person.appRole)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Team</dt>
              <dd className="mt-0.5 font-medium">{person.team || "Not specified"}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">
            {currentSite
              ? <>Checked in at <EntityName kind="site">{currentSite.name}</EntityName>{person.paused ? " (sharing paused)" : ""}</>
              : isOnShift(person)
                ? "Checked in at another site"
                : "Not checked in"}
            {hours > 0 ? ` · ${formatHours(hours)} today` : ""}
          </p>
          <div className="flex flex-wrap gap-1.5" aria-label="Assigned sites">
            {sites.map((site) => (
              <Link
                key={site.id}
                href={`/sites/${site.id}`}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs hover:text-primary"
              >
                {site.id === currentSite?.id && <span className="size-1.5 shrink-0 rounded-full bg-success" />}
                <span className="truncate"><EntityName kind="site">{site.name}</EntityName></span>
              </Link>
            ))}
          </div>
          <div className="rounded-lg border border-border bg-card p-3">
            {permissionSite ? (
              <InventoryEditAccessControl
                key={`${person.id}:${permissionSite.id}`}
                person={person}
                site={permissionSite}
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                Select a site above to manage inventory editing access for this person.
              </p>
            )}
          </div>
          <Link
            href={`/crew/${person.id}`}
            aria-label={`Full details for ${person.name}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Full details <ExternalLink className="size-3.5" />
          </Link>
        </div>
      )}
    </li>
  );
}
