import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_CREW_DRAWER_VIEW,
  getCrewDrawerView,
  subscribeCrewDrawerView,
  updateCrewDrawerView,
} from "./crewDrawerState.ts";

test("returning from a profile restores the drawer's filter, page and expanded person", () => {
  const key = "restore-admin:project:one";
  updateCrewDrawerView(key, {
    open: true,
    search: "Mason",
    siteFilter: "north",
    pageSize: 25,
    requestedPage: { key: "matching-people", page: 2 },
    expandedPersonId: "person-26",
  });
  const restored = getCrewDrawerView(key);
  assert.equal(restored.open, true);
  assert.equal(restored.search, "Mason");
  assert.equal(restored.siteFilter, "north");
  assert.equal(restored.requestedPage.page, 2);
  assert.equal(restored.expandedPersonId, "person-26");
  updateCrewDrawerView(key, { open: false });
  updateCrewDrawerView(key, { open: true });
  assert.equal(getCrewDrawerView(key).search, "Mason");
  assert.equal(DEFAULT_CREW_DRAWER_VIEW.search, "");
});

test("drawer state is scoped to both admin and site/project", () => {
  updateCrewDrawerView("scope-admin:site:one", { open: true, search: "Private search" });
  assert.equal(getCrewDrawerView("other-admin:site:one").open, false);
  assert.equal(getCrewDrawerView("scope-admin:project:one").search, "");
  assert.equal(getCrewDrawerView("scope-admin:site:two").search, "");
});

test("only subscribed views are notified and closing a drawer can unsubscribe cleanly", () => {
  let first = 0;
  let other = 0;
  const stop = subscribeCrewDrawerView("watch:first", () => {
    first++;
  });
  const stopOther = subscribeCrewDrawerView("watch:other", () => {
    other++;
  });
  updateCrewDrawerView("watch:first", { open: true });
  assert.equal(first, 1);
  assert.equal(other, 0);
  stop();
  updateCrewDrawerView("watch:first", { search: "Later" });
  assert.equal(first, 1);
  stopOther();
});
