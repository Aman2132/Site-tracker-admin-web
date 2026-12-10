/** Prioritize the current assignment, then the latest different site; preserve all other ordering. */
export function prioritizeSites<T extends { id: string }>(sites: T[], currentSiteId: string | null | undefined, visits: Record<string, number>) {
  const assigned = new Set(sites.map(site => site.id));
  const lastCheckedInSiteId = Object.keys(visits)
    .filter(id => assigned.has(id) && id !== currentSiteId && Number.isFinite(visits[id]) && visits[id] > 0)
    .sort((a, b) => visits[b] - visits[a] || a.localeCompare(b))[0];
  const rank = (id: string) => id === currentSiteId ? 0 : id === lastCheckedInSiteId ? 1 : 2;
  return { sites: [...sites].sort((a, b) => rank(a.id) - rank(b.id)), lastCheckedInSiteId };
}

export function visitsFromSessions(sessions: { siteId: string; start: number }[]): Record<string, number> {
  const visits: Record<string, number> = {};
  for (const session of sessions) {
    if (session.siteId && Number.isFinite(session.start) && session.start > 0) visits[session.siteId] = Math.max(visits[session.siteId] ?? 0, session.start);
  }
  return visits;
}
