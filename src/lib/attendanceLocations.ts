import { DAY, MINUTE, dayStart, fromLocalInput, toLocalInput } from "./time.ts";
import type { ActivityEvent, AttendanceLocation, AttendanceMapPoint } from "../types/domain.ts";

export type AttendanceRange = "today" | "week";
export type AttendancePeriod = { since: number; until?: number };

/** Date/time fields always mean Nepal time, regardless of the browser's timezone. */
export function customAttendancePeriod(start: string, end: string): AttendancePeriod | string {
  const since = fromLocalInput(start);
  const endMinute = fromLocalInput(end);
  if (!Number.isFinite(since) || toLocalInput(since) !== start) return "Enter a valid start date and time.";
  if (!Number.isFinite(endMinute) || toLocalInput(endMinute) !== end) return "Enter a valid end date and time.";
  if (endMinute < since) return "End must be on or after the start date and time.";
  // Include all seconds in the selected end minute.
  return { since, until: endMinute + MINUTE - 1 };
}

/** Last 7 calendar days includes today; all boundaries are in Nepal time. */
export function attendanceSince(range: AttendanceRange, now: number): number {
  return dayStart(now) - (range === "week" ? 6 * DAY : 0);
}

export function attendanceLocation(value: unknown): AttendanceLocation | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { lat, lng, accuracy, capturedAt } = value as Record<string, unknown>;
  if (
    typeof lat !== "number" ||
    !Number.isFinite(lat) ||
    Math.abs(lat) > 90 ||
    typeof lng !== "number" ||
    !Number.isFinite(lng) ||
    Math.abs(lng) > 180 ||
    typeof accuracy !== "number" ||
    !Number.isFinite(accuracy) ||
    accuracy < 0 ||
    typeof capturedAt !== "number" ||
    !Number.isFinite(capturedAt)
  )
    return undefined;
  return { lat, lng, accuracy, capturedAt };
}

export function attendanceRecords(
  events: ActivityEvent[],
  personId: string,
  since: number,
  until: number,
): ActivityEvent[] {
  return events
    .filter(
      (event) =>
        event.personId === personId &&
        (event.kind === "checkin" || event.kind === "checkout") &&
        (event.occurredAt ?? event.at) >= since &&
        (event.occurredAt ?? event.at) <= until,
    )
    .sort((a, b) => (b.occurredAt ?? b.at) - (a.occurredAt ?? a.at));
}

export function attendancePoints(events: ActivityEvent[]): AttendanceMapPoint[] {
  return events.flatMap((event) => {
    const location = attendanceLocation(event.location);
    if (!location || (event.kind !== "checkin" && event.kind !== "checkout")) return [];
    return [{ ...location, id: event.id, kind: event.kind, at: event.occurredAt ?? event.at, siteId: event.siteId }];
  });
}
