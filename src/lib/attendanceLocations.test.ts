import assert from "node:assert/strict";
import { test } from "node:test";

import { attendanceLocation, attendancePoints, attendanceRecords, attendanceSince, customAttendancePeriod } from "./attendanceLocations.ts";
import { toEvent } from "./live.ts";
import { DAY, dayStart } from "./time.ts";

const now = Date.parse("2026-12-08T04:00:00Z");
const fix = { lat: 27.7, lng: 85.3, accuracy: 8, capturedAt: now - 5000 };
const event = (id: string, type = "checkin", occurredAt = now - 1000, location: unknown = fix, personId = "p1") =>
  toEvent(id, { type, occurredAt, location, personId, siteId: "s1", at: now }, now);

test("today and last 7 days use Nepal midnight and include today", () => {
  assert.equal(attendanceSince("today", now), dayStart(now));
  assert.equal(attendanceSince("week", now), dayStart(now) - 6 * DAY);
  const beforeMidnight = Date.parse("2026-12-07T18:14:59Z");
  assert.equal(attendanceSince("today", beforeMidnight + 1000) - attendanceSince("today", beforeMidnight), DAY);
});

test("custom date/time ranges use Nepal time and include the entire end minute", () => {
  const period = customAttendancePeriod("2026-12-08T16:47", "2026-12-08T16:47");
  assert.notEqual(typeof period, "string");
  if (typeof period === "string") return;
  const since = Date.parse("2026-12-08T11:02:00Z");
  assert.deepEqual(period, { since, until: since + 59_999 });
  assert.deepEqual(attendanceRecords([
    event("before", "checkin", since - 1),
    event("first", "checkin", since),
    event("last", "checkout", since + 59_999),
    event("after", "checkout", since + 60_000),
  ], "p1", period.since, period.until!).map(record => record.id), ["last", "first"]);
});

test("custom ranges reject empty, malformed, impossible and reversed dates", () => {
  for (const [start, end] of [
    ["", "2026-12-08T16:47"],
    ["2026-12-08T16:47", ""],
    ["bad", "2026-12-08T16:47"],
    ["2026-02-30T16:47", "2026-12-08T16:47"],
    ["2026-12-08T16:48", "2026-12-08T16:47"],
  ]) assert.equal(typeof customAttendancePeriod(start, end), "string");
});

test("custom ranges support arbitrary months and hours across Nepal midnight", () => {
  assert.deepEqual(customAttendancePeriod("2026-10-01T23:30", "2026-12-08T01:15"), {
    since: Date.parse("2026-10-01T17:45:00Z"),
    until: Date.parse("2026-12-07T19:30:59.999Z"),
  });
});

test("filters by person and event occurrence time, excluding pauses, resumes, and future events", () => {
  const since = attendanceSince("today", now);
  const events = [
    event("in"),
    event("out", "checkout", now - 500),
    event("pause", "pause"),
    event("resume", "resume"),
    event("other", "checkin", now - 1000, fix, "p2"),
    event("old", "checkin", since - 1),
    event("future", "checkout", now + 1),
  ];
  assert.deepEqual(
    attendanceRecords(events, "p1", since, now).map((event) => event.id),
    ["out", "in"],
  );
});

test("last 7 days includes its first boundary but excludes the previous day", () => {
  const since = attendanceSince("week", now);
  assert.deepEqual(
    attendanceRecords([event("first", "checkin", since), event("too-old", "checkin", since - 1)], "p1", since, now).map(
      (event) => event.id,
    ),
    ["first"],
  );
});

test("GPS-free and old records remain readable but never produce invented map points", () => {
  const old = toEvent("legacy", { type: "checkout", personId: "p1", at: now - 2000 }, now);
  const noFix = event("no-fix", "checkin", now - 1000, null);
  assert.equal(attendanceRecords([old, noFix], "p1", dayStart(now), now).length, 2);
  assert.deepEqual(attendancePoints([old, noFix]), []);
});

test("map points retain exact GPS accuracy, timestamp, and check-in/out type", () => {
  assert.deepEqual(attendancePoints([event("in")]), [
    { ...fix, id: "in", kind: "checkin", at: now - 1000, siteId: "s1" },
  ]);
  for (const invalid of [
    null,
    {},
    { ...fix, lat: 91 },
    { ...fix, lng: Infinity },
    { ...fix, accuracy: -1 },
    { ...fix, capturedAt: NaN },
  ]) {
    assert.equal(attendanceLocation(invalid), undefined);
  }
});
