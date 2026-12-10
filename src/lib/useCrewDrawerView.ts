"use client";

import { useCallback, useSyncExternalStore } from "react";

import {
  DEFAULT_CREW_DRAWER_VIEW,
  getCrewDrawerView,
  subscribeCrewDrawerView,
  updateCrewDrawerView,
  type CrewDrawerView,
} from "./crewDrawerState";

export function useCrewDrawerView(key: string) {
  const subscribe = useCallback((listener: () => void) => subscribeCrewDrawerView(key, listener), [key]);
  const snapshot = useCallback(() => getCrewDrawerView(key), [key]);
  const view = useSyncExternalStore(subscribe, snapshot, () => DEFAULT_CREW_DRAWER_VIEW);
  const update = useCallback((patch: Partial<CrewDrawerView>) => updateCrewDrawerView(key, patch), [key]);
  return [view, update] as const;
}
