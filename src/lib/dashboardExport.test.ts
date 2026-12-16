import assert from "node:assert/strict";
import { test } from "node:test";
import { dashboardExport, type ExportData } from "./dashboardExport.ts";
import { excelBuffer } from "./excelExport.ts";
import ExcelJS from "exceljs";

const site = (id: string, projectId: string) => ({ id, projectId, name: id, code: id, status: "active" as const, startedAt: 1, manager: "", color: "#000000" });
const person = (id: string) => ({ id, name: id, email: "", phone: "", jobTitle: "", team: "", appRole: "worker" as const, color: "#000000", status: "offline" as const, kind: "still" as const, siteIds: ["north", "other"] });
const data: ExportData = {
  projects: ["project", "outside"].map(id => ({ id, name: id, code: id, status: "active", manager: "", color: "#000000", startedAt: 1 })),
  sites: [site("north", "project"), site("south", "project"), site("other", "outside")], crew: [person("a"), person("b")],
  siteInventory: ["north", "other"].map(siteId => ({ id: siteId, siteId, projectId: siteId === "north" ? "project" : "outside", projectItemId: siteId, name: siteId, unit: "kg", quantity: 10, usedQuantity: 12, allocatedAt: 1, supervisorUpdatedAt: 2 })),
  projectInventory: [], inventory: [], inventoryUsage: [], sessions: [], events: [], photos: [],
};
test("project/site scopes exclude unrelated records and preserve overuse and review state", () => {
  const project = dashboardExport("/projects/project", data, 1);
  assert.equal(project.sheets.find(s => s.name === "Sites")?.rows.length, 2);
  const rows = project.sheets.find(s => s.name === "Site allocations")!.rows;
  assert.equal(rows.length, 1); assert.ok(rows[0].includes(-2)); assert.ok(rows[0].includes("On-site update"));
  assert.equal(dashboardExport("/sites/north", data).sheets.find(s => s.name === "Sites")?.rows.length, 1);
  assert.throws(() => dashboardExport("/sites/missing", data), /unavailable/);
});
test("crew export includes only their own attendance and usage", () => {
  const local = { ...data, sessions: [{ id: "one", personId: "a", siteId: "north", start: 1, end: 3600001 }, { id: "two", personId: "b", siteId: "north", start: 1, end: 3600001 }] };
  const report = dashboardExport("/crew/a", local);
  assert.equal(report.sheets.find(s => s.name === "Crew")?.rows.length, 1);
  assert.equal(report.sheets.find(s => s.name === "Attendance")?.rows.length, 1);
  assert.ok(report.sheets[0].rows.some(r => String(r[1]).includes("not a complete historical backup")));
});
test("xlsx roundtrip preserves numeric cells and formula-like text without executing it", async () => {
  const buffer = await excelBuffer([{ name: "Data", columns: ["Text", "Quantity", "State"], rows: [["=1+1", 2.5, "On-site update"], ["<site>& name", -2, null]] }]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const sheet = workbook.getWorksheet("Data")!;
  assert.equal(sheet.getCell("A2").value, "=1+1"); assert.equal(sheet.getCell("B2").value, 2.5);
  assert.equal(sheet.getCell("A3").value, "<site>& name"); assert.equal(sheet.getCell("B3").value, -2);
  assert.equal(sheet.getCell("A2").fill.type, "pattern");
});
