import assert from "node:assert/strict";
import { test } from "node:test";

import { prioritizeSites, visitsFromSessions } from "./sitePriority.ts";

const sites = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
test("per-person lists prioritize current and last different assignments without mutating input", () => {
  const visits = visitsFromSessions([{ siteId: "a", start: 10 }, { siteId: "b", start: 20 }, { siteId: "d", start: 30 }, { siteId: "d", start: 40 }]);
  const result = prioritizeSites(sites, "d", visits);
  assert.deepEqual(result.sites.map(site => site.id), ["d", "b", "a", "c"]);
  assert.equal(result.lastCheckedInSiteId, "b");
  assert.deepEqual(sites.map(site => site.id), ["a", "b", "c", "d"]);
});
test("after checkout the latest assigned site is first; removed or invalid history has no tag", () => {
  const result = prioritizeSites(sites, undefined, { removed: 200, c: 50, a: 10 });
  assert.equal(result.sites[0].id, "c");
  assert.equal(result.lastCheckedInSiteId, "c");
  assert.equal(prioritizeSites(sites, "a", { a: 100, b: NaN, removed: 200 }).lastCheckedInSiteId, undefined);
});
