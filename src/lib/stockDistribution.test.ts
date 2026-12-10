import assert from "node:assert/strict";
import { test } from "node:test";

import { stockDistribution } from "./stockDistribution.ts";
import type { ProjectInventoryItem, Site, SiteInventoryAllocation } from "../types/domain.ts";

const item: ProjectInventoryItem = {
  id: "cement",
  projectId: "project",
  name: "Cement",
  unit: "bags",
  quantity: 100,
  allocatedQuantity: 70,
  usedQuantity: 16,
  receivedAt: 1,
};
const site = (id: string, projectId = "project"): Site => ({
  id,
  projectId,
  name: id,
  code: id,
  manager: "",
  color: "blue",
  startedAt: 1,
  status: "active",
});
const allocation = (
  id: string,
  siteId: string,
  quantity: number,
  usedQuantity: number,
  changes: Partial<SiteInventoryAllocation> = {},
): SiteInventoryAllocation => ({
  id,
  projectId: "project",
  projectItemId: "cement",
  siteId,
  quantity,
  usedQuantity,
  name: "Cement",
  unit: "bags",
  allocatedAt: 1,
  ...changes,
});

test("stock distribution groups repeated allocations by site and keeps unallocated project stock separate", () => {
  const result = stockDistribution(
    item,
    [allocation("one", "north", 25, 7), allocation("two", "north", 15, 3), allocation("three", "south", 30, 6)],
    [site("north"), site("south"), site("empty")],
  );
  assert.deepEqual([result.allocated, result.used, result.unallocated, result.totalsDiffer], [70, 16, 30, false]);
  assert.deepEqual(
    result.sites.map((row) => [row.siteId, row.allocated, row.used, row.remaining, row.share]),
    [
      ["north", 40, 10, 30, 40],
      ["south", 30, 6, 24, 30],
      ["empty", 0, 0, 0, 0],
    ],
  );
});

test("other project items and other projects cannot leak into a stock breakdown", () => {
  const result = stockDistribution(
    { ...item, allocatedQuantity: 0, usedQuantity: 0 },
    [
      allocation("other-item", "north", 20, 1, { projectItemId: "steel" }),
      allocation("other-project", "outside", 20, 1, { projectId: "other" }),
    ],
    [site("north"), site("outside", "other")],
  );
  assert.equal(result.allocated, 0);
  assert.equal(result.unallocated, 100);
  assert.deepEqual(
    result.sites.map((row) => row.siteId),
    ["north"],
  );
});

test("over-usage and inconsistent saved totals remain visible instead of being clamped away", () => {
  const result = stockDistribution(
    item,
    [allocation("over", "north", 10, 14), allocation("missing", "removed", 5, 1)],
    [site("north")],
  );
  assert.equal(result.sites.find((row) => row.siteId === "north")?.remaining, -4);
  assert.equal(result.sites.find((row) => row.siteId === "removed")?.inProject, false);
  assert.equal(result.allocated, 15);
  assert.equal(result.totalsDiffer, true);
});

test("zero stock and fractional allocations have stable percentages and totals", () => {
  const zero = stockDistribution({ ...item, quantity: 0, allocatedQuantity: 0, usedQuantity: 0 }, [], [site("north")]);
  assert.equal(zero.sites[0].share, 0);
  assert.equal(zero.unallocated, 0);
  const fractional = stockDistribution(
    { ...item, quantity: 1, allocatedQuantity: 0.3, usedQuantity: 0.1 },
    [allocation("a", "north", 0.1, 0.1), allocation("b", "north", 0.2, 0)],
    [site("north")],
  );
  assert.equal(fractional.allocated, 0.3);
  assert.equal(fractional.unallocated, 0.7);
  assert.equal(fractional.sites[0].remaining, 0.2);
  assert.equal(fractional.totalsDiffer, false);
});
