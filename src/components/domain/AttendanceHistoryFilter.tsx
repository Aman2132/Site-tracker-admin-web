"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { attendanceSince, customAttendancePeriod, type AttendancePeriod } from "@/lib/attendanceLocations";
import { formatDate, formatTime } from "@/lib/format";
import { toLocalInput } from "@/lib/time";

import { Field, TextInput } from "./FormBits";
import { SegmentedControl } from "./SegmentedControl";

export type HistorySelection = { preset: "today" | "week" } | { preset: "custom"; period: AttendancePeriod };

export function AttendanceHistoryFilter({ selection, now, onChange }: {
  selection: HistorySelection;
  now: number;
  onChange: (selection: HistorySelection) => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState(() => toLocalInput(attendanceSince("today", now)));
  const [end, setEnd] = useState(() => toLocalInput(now));
  const [error, setError] = useState<string | null>(null);
  const value = editing ? "custom" : selection.preset;

  return (
    <div className="mb-4 space-y-3">
      <SegmentedControl
        value={value}
        size="sm"
        options={[
          { value: "today", label: "Today" },
          { value: "week", label: "Last 7 days" },
          { value: "custom", label: "Custom" },
        ]}
        onChange={(preset) => {
          setError(null);
          setEditing(preset === "custom");
          if (preset !== "custom") onChange({ preset });
        }}
      />
      {(editing || selection.preset === "custom") && (
        <form
          className="space-y-3 rounded-xl border border-border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            const period = customAttendancePeriod(start, end);
            if (typeof period === "string") { setError(period); return; }
            setError(null);
            setEditing(false);
            onChange({ preset: "custom", period });
          }}
        >
          <p className="text-xs text-muted-foreground">Choose any date and time range · Nepal time (UTC+5:45)</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From" htmlFor={`${id}-from`}>
              <TextInput id={`${id}-from`} type="datetime-local" required value={start}
                onChange={(event) => { setStart(event.target.value); setError(null); }} />
            </Field>
            <Field label="To" htmlFor={`${id}-to`}>
              <TextInput id={`${id}-to`} type="datetime-local" required value={end}
                onChange={(event) => { setEnd(event.target.value); setError(null); }} />
            </Field>
          </div>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <Button type="submit" size="sm">Apply range</Button>
        </form>
      )}
      <p className="text-xs text-muted-foreground" role="status">
        {selection.preset === "custom"
          ? `Showing ${formatDate(selection.period.since)} ${formatTime(selection.period.since)} – ${formatDate(selection.period.until!)} ${formatTime(selection.period.until!)} · Nepal time`
          : selection.preset === "today" ? "Showing today · Nepal time" : "Showing the last 7 calendar days · Nepal time"}
      </p>
    </div>
  );
}
