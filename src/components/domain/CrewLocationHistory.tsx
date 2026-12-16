"use client";

import { EntityName } from "@/components/domain/EntityName";
import { useState } from "react";
import { Navigation } from "lucide-react";

import { CrewMap } from "./CrewMap";
import { Panel } from "./Panel";
import { AttendanceHistoryFilter, type HistorySelection } from "./AttendanceHistoryFilter";
import { crewDirectionsUrl, hasPosition } from "./crewMapShared";
import { buttonVariants } from "@/components/ui/button";
import { attendancePoints, attendanceSince } from "@/lib/attendanceLocations";
import { formatDateTime } from "@/lib/format";
import { useAttendanceHistory } from "@/lib/useAttendanceHistory";
import { cn } from "@/lib/utils";
import type { CrewMember, Site } from "@/types/domain";

export function CrewLocationHistory({ person, sites, now }: { person: CrewMember; sites: Site[]; now: number }) {
  const [selection, setSelection] = useState<HistorySelection>({ preset: "today" });
  const [focusPointId, setFocusPointId] = useState<string | null>(null);
  const period = selection.preset === "custom" ? selection.period : { since: attendanceSince(selection.preset, now) };
  const { records, loading, error } = useAttendanceHistory(person.id, period, now);
  const points = attendancePoints(records);
  const directionsUrl = crewDirectionsUrl(person);
  return (
    <Panel
      title="Check-in & check-out locations"
      description="Recorded GPS locations · Nepal time"
      action={
        directionsUrl && (
          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Directions to ${person.name} in Google Maps (opens in a new tab)`}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "rounded-lg")}
          >
            <Navigation /> Directions
          </a>
        )
      }
    >
      <AttendanceHistoryFilter selection={selection} now={now} onChange={(value) => {
        setSelection(value);
        setFocusPointId(null);
      }} />
      {(points.length > 0 || hasPosition(person)) && (
        <CrewMap
          crew={[person]}
          sites={sites}
          attendancePoints={points}
          focusAttendanceId={focusPointId}
          fitKey={`${person.id}|${period.since}|${period.until ?? "live"}|${points.map((point) => point.id).join(",")}`}
          className="h-[300px] w-full"
        />
      )}
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span>
          <span className="mr-1 inline-block size-2 rounded-full bg-emerald-600" />
          Check-in
        </span>
        <span>
          <span className="mr-1 inline-block size-2 rounded-full bg-orange-600" />
          Check-out
        </span>
        {hasPosition(person) && <span>Initials: last known location</span>}
      </div>
      {loading ? (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          Loading check-ins…
        </p>
      ) : error ? (
        <p className="mt-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : records.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          No recorded check-in/out locations for this period. Older app versions did not record these locations.
        </p>
      ) : (
        <ul className="mt-3 max-h-64 divide-y divide-border overflow-y-auto">
          {records.map((record) => {
            const point = points.find((point) => point.id === record.id);
            return (
              <li key={record.id}>
                <button
                  type="button"
                  disabled={!point}
                  onClick={() => setFocusPointId(record.id)}
                  className="w-full rounded-lg px-2 py-3 text-left text-sm enabled:hover:bg-muted disabled:cursor-default"
                >
                  <div className="font-semibold">
                    {record.kind === "checkin" ? "Checked in" : "Checked out"} ·{" "}
                    {formatDateTime(record.occurredAt ?? record.at)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    <EntityName kind="site">{sites.find((site) => site.id === record.siteId)?.name ?? "Unknown site"}</EntityName> ·{" "}
                    {point ? `GPS ±${Math.round(point.accuracy)} m` : "Location unavailable"}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
