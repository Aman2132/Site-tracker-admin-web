import assert from "node:assert/strict";
import { test } from "node:test";

import { assignedPeople, filterAssignedPeople, paginateAssignedPeople } from "./assignedPeople.ts";
import type { CrewMember, Site } from "../types/domain.ts";

const site = (id: string): Site => ({
  id,
  name: id,
  code: id,
  status: "active",
  startedAt: 1,
  manager: "",
  color: "blue",
});
const person = (id: string, siteIds: string[], changes: Partial<CrewMember> = {}): CrewMember => ({
  id,
  name: id,
  siteIds,
  email: "",
  phone: "",
  jobTitle: "Mason",
  team: "Team Alpha",
  appRole: "worker",
  color: "blue",
  status: "offline",
  kind: "still",
  ...changes,
});
const sites = [site("north"), site("south")];
const people = [
  person("Zara", ["north", "south", "outside"]),
  person("Asha", ["north"], { appRole: "supervisor" }),
  person("Admin", ["south"], { appRole: "owner" }),
  person("Former", ["north"], { status: "deactivated" }),
  person("Other project", ["outside"]),
];

test("project people are deduplicated across sites and show only assignments in that project", () => {
  const result = assignedPeople([...people, people[0]], sites);
  assert.equal(result.length, 4);
  assert.deepEqual(
    result.find((row) => row.person.id === "Zara")?.sites.map((value) => value.id),
    ["north", "south"],
  );
  assert.equal(
    result.some((row) => row.person.id === "Other project"),
    false,
  );
  assert.equal(result.filter((row) => row.person.id === "Zara").length, 1);
});

test("site rosters include assigned admins, supervisors and deactivated accounts with their status", () => {
  const result = assignedPeople(people, [site("north")]);
  assert.deepEqual(
    result.map((row) => row.person.id),
    ["Asha", "Former", "Zara"],
  );
  assert.equal(result.find((row) => row.person.id === "Former")?.person.status, "deactivated");
  assert.equal(
    assignedPeople(people, [site("south")]).some((row) => row.person.appRole === "owner"),
    true,
  );
});

test("site and search filters intersect without changing the underlying assignment list", () => {
  const rows = assignedPeople(people, sites);
  assert.deepEqual(
    filterAssignedPeople(rows, "south", "").map((row) => row.person.id),
    ["Admin", "Zara"],
  );
  assert.deepEqual(
    filterAssignedPeople(rows, "south", " ZARA alpha ").map((row) => row.person.id),
    ["Zara"],
  );
  assert.equal(filterAssignedPeople(rows, "south", "Asha").length, 0);
  assert.equal(filterAssignedPeople(rows, "", "mason").length, 4);
  assert.equal(rows.length, 4);
});

test("projects without sites and sites without people produce a useful empty roster", () => {
  assert.deepEqual(assignedPeople(people, []), []);
  assert.deepEqual(assignedPeople(people, [site("empty")]), []);
});

test("pagination covers every person once, with correct last-page ranges", () => {
  const rows = assignedPeople(
    Array.from({ length: 27 }, (_, i) => person(`Person ${String(i).padStart(2, "0")}`, ["north"])),
    sites,
  );
  const pages = [1, 2, 3].map((page) => paginateAssignedPeople(rows, page));
  assert.deepEqual(
    pages.map((page) => [page.start, page.end, page.pageCount]),
    [
      [1, 10, 3],
      [11, 20, 3],
      [21, 27, 3],
    ],
  );
  assert.deepEqual(
    pages.flatMap((page) => page.items.map((row) => row.person.id)),
    rows.map((row) => row.person.id),
  );
  assert.equal(paginateAssignedPeople(rows, 2, 25).items.length, 2);
  assert.equal(paginateAssignedPeople(rows, 1, 50).items.length, 27);
});

test("search and site filters cover people on later pages before pagination", () => {
  const rows = assignedPeople(
    Array.from({ length: 27 }, (_, i) =>
      person(`Person ${String(i).padStart(2, "0")}`, [i === 26 ? "south" : "north"]),
    ),
    sites,
  );
  const filtered = filterAssignedPeople(rows, "south", "Person 26");
  const result = paginateAssignedPeople(filtered, 3);
  assert.equal(result.page, 1);
  assert.equal(result.items[0].person.id, "Person 26");
});

test("empty or reduced live rosters and invalid page requests remain within valid bounds", () => {
  const rows = assignedPeople(people, sites);
  assert.equal(paginateAssignedPeople(rows, 99).page, 1);
  assert.equal(paginateAssignedPeople(rows, -5).page, 1);
  assert.equal(paginateAssignedPeople(rows, NaN, 0).items.length, rows.length);
  const empty = paginateAssignedPeople([], 9);
  assert.deepEqual([empty.start, empty.end, empty.page, empty.pageCount, empty.items.length], [0, 0, 1, 1, 0]);
});
