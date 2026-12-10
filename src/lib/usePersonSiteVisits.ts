"use client";

import { collection, onSnapshot, query, where } from "firebase/firestore";
import { useEffect, useState } from "react";

import { firebase } from "./firebase";
import { visitsFromSessions } from "./sitePriority";

const EMPTY: Record<string, number> = {};

/** Query the selected person's complete history, independently of dashboard attendance windows. */
export function usePersonSiteVisits(personId: string | undefined) {
  const [result, setResult] = useState<{ personId: string; visits: Record<string, number> } | null>(null);
  useEffect(() => {
    if (!personId) return;
    return onSnapshot(query(collection(firebase().db, "sessions"), where("personId", "==", personId)), snapshot => {
      const sessions = snapshot.docs.map(record => ({ siteId: String(record.data().siteId ?? ""), start: Number(record.data().start ?? 0) }));
      setResult({ personId, visits: visitsFromSessions(sessions) });
    }, error => { console.warn("[site history] couldn't load visits", error); setResult({ personId, visits: EMPTY }); });
  }, [personId]);
  return personId && result?.personId === personId ? result.visits : EMPTY;
}
