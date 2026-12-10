import type { CrewMember, Site } from "../types/domain.ts";

export interface AssignedPerson {
  person: CrewMember;
  sites: Site[];
}

export const ASSIGNED_PEOPLE_PAGE_SIZES = [10, 25, 50] as const;

/** Pagination follows filtering, so membership and search always cover the complete roster. */
export function paginateAssignedPeople(rows: AssignedPerson[], requestedPage: number, requestedSize = 10) {
  const pageSize = Number.isFinite(requestedSize) && requestedSize >= 1 ? Math.floor(requestedSize) : 10;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(pageCount, Math.max(1, Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1));
  const offset = (page - 1) * pageSize;
  return {
    items: rows.slice(offset, offset + pageSize),
    page,
    pageCount,
    start: rows.length ? offset + 1 : 0,
    end: Math.min(offset + pageSize, rows.length),
  };
}

/** Project membership is the union of its site assignments, with one row per person. */
export function assignedPeople(people: CrewMember[], sites: Site[]): AssignedPerson[] {
  const rows = new Map<string, AssignedPerson>();
  for (const person of people) {
    const assignments = sites.filter((site) => person.siteIds.includes(site.id));
    if (assignments.length) rows.set(person.id, { person, sites: assignments });
  }
  return [...rows.values()].sort(
    (a, b) => a.person.name.localeCompare(b.person.name) || a.person.id.localeCompare(b.person.id),
  );
}

export function filterAssignedPeople(rows: AssignedPerson[], siteId: string, query: string): AssignedPerson[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(
    (row) =>
      (!siteId || row.sites.some((site) => site.id === siteId)) &&
      terms.every((term) =>
        [row.person.name, row.person.jobTitle, row.person.team].join(" ").toLocaleLowerCase().includes(term),
      ),
  );
}
