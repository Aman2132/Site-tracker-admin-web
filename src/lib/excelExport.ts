import ExcelJS from "exceljs";
import type { ExportSheet } from "./dashboardExport.ts";

/** Keep untrusted cell text as strings: never turn values beginning '=' into formulas. */
export async function excelBuffer(sheets: ExportSheet[]): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Site Tracker";
  for (const table of sheets) {
    const sheet = workbook.addWorksheet(table.name.slice(0, 31));
    sheet.columns = table.columns.map((header) => ({ header, width: Math.min(48, Math.max(16, header.length + 3)) }));
    sheet.addRows(
      table.rows.map((row) =>
        row.map((value) =>
          typeof value === "number" && !Number.isFinite(value)
            ? null
            : typeof value === "string"
              ? value.slice(0, 32767)
              : value,
        ),
      ),
    );
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: table.columns.length } };
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF24365B" } };
    sheet.getRow(1).height = 26;
    sheet.eachRow((row, index) => {
      if (index > 1 && row.values && table.rows[index - 2]?.includes("On-site update"))
        row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3EDFF" } };
      row.alignment = { vertical: "top", wrapText: true };
    });
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

export async function downloadExcel(title: string, sheets: ExportSheet[]) {
  const buffer = await excelBuffer(sheets);
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
  anchor.download = `Site Tracker - ${title.replace(/[<>:"/\\|?*]/g, "-").slice(0, 100)} - ${day}.xlsx`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
