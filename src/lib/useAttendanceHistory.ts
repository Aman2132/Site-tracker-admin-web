"use client";

import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { useEffect, useState } from "react";

import { attendanceRecords, type AttendancePeriod } from "./attendanceLocations";
import { firebase } from "./firebase";
import { toEvent } from "./live";
import type { ActivityEvent } from "@/types/domain";

/** A dedicated per-person history, independent of the global activity feed's 300-event cap. */
export function useAttendanceHistory(personId: string, { since, until }: AttendancePeriod, now: number) {
  const key = `${personId}|${since}|${until ?? "live"}`;
  const [result, setResult] = useState<{
    key: string;
    events: ActivityEvent[];
    receivedAt: number;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    let active = true;
    const history = query(
      collection(firebase().db, "events"),
      where("personId", "==", personId),
      where("occurredAt", ">=", since),
      ...(until === undefined ? [] : [where("occurredAt", "<=", until)]),
      orderBy("occurredAt", "desc"),
    );
    const unsubscribe = onSnapshot(
      history,
      (snapshot) => {
        const receivedAt = Date.now();
        if (active)
          setResult({
            key,
            events: snapshot.docs.map((doc) => toEvent(doc.id, doc.data(), receivedAt)),
            receivedAt,
            error: null,
          });
      },
      () => {
        if (active)
          setResult({
            key,
            events: [],
            receivedAt: Date.now(),
            error: "Could not load check-in locations. Try reloading.",
          });
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [personId, since, until, key]);
  const current = result?.key === key ? result : null;
  return {
    records: attendanceRecords(current?.events ?? [], personId, since, until ?? Math.max(now, current?.receivedAt ?? now)),
    loading: current === null,
    error: current?.error ?? null,
  };
}
