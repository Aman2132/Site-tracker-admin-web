/** Tab-memory view state preserves a crew drawer when navigating back from a full profile. */
export interface CrewDrawerView {
  open: boolean;
  search: string;
  siteFilter: string;
  pageSize: number;
  requestedPage: { key: string; page: number };
  expandedPersonId: string | null;
}

export const DEFAULT_CREW_DRAWER_VIEW: CrewDrawerView = {
  open: false,
  search: "",
  siteFilter: "",
  pageSize: 10,
  requestedPage: { key: "", page: 1 },
  expandedPersonId: null,
};
const views = new Map<string, CrewDrawerView>();
const listeners = new Map<string, Set<() => void>>();

export const getCrewDrawerView = (key: string) => views.get(key) ?? DEFAULT_CREW_DRAWER_VIEW;
export function updateCrewDrawerView(key: string, patch: Partial<CrewDrawerView>) {
  views.set(key, { ...getCrewDrawerView(key), ...patch });
  listeners.get(key)?.forEach((listener) => listener());
}
export function subscribeCrewDrawerView(key: string, listener: () => void) {
  const subscribers = listeners.get(key) ?? new Set<() => void>();
  listeners.set(key, subscribers);
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
    if (!subscribers.size) listeners.delete(key);
  };
}
