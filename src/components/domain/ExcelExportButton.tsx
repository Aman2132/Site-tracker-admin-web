"use client";

import { FileSpreadsheet, Loader2 } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useIsSuperadmin } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { auditExport, dashboardExport, type ExportSheet } from "@/lib/dashboardExport";
import { logAction, useAdminAudit, useAdminViews, useLiveStore } from "@/lib/store";

export function ExcelExportButton() {
  const path = usePathname();
  const superadmin = useIsSuperadmin();
  if (path === "/settings") return null;
  if (path === "/audit") return superadmin ? <AuditExcelButton /> : null;
  if (path === "/admins" && !superadmin) return null;
  return <PageExcelButton key={path} path={path} />;
}
function PageExcelButton({ path }: { path: string }) {
  const data = useLiveStore();
  return <ExportControl disabled={!data.ready || Boolean(data.error)} prepare={() => dashboardExport(path, data)} />;
}
function AuditExcelButton() {
  const { entries, error } = useAdminAudit();
  const views = useAdminViews(true);
  return (
    <ExportControl
      disabled={!entries || !views.entries || Boolean(error || views.error)}
      prepare={() => ({
        title: "Audit log",
        sheets: [
          {
            name: "Export info",
            columns: ["Setting", "Value"],
            rows: [
              ["Scope", "Recent audit log and page views"],
              ["History limits", "Loaded records only; dashboard history limits apply. Filters are not applied."],
            ],
          },
          ...auditExport(entries ?? [], views.entries ?? []),
        ],
      })}
    />
  );
}
function ExportControl({
  disabled,
  prepare,
}: {
  disabled: boolean;
  prepare: () => { title: string; sheets: ExportSheet[] };
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ title: string; sheets: ExportSheet[] } | null>(null);
  const show = () => {
    try {
      setReport(prepare());
      setOpen(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not prepare export");
    }
  };
  const download = async () => {
    if (busy || !report) return;
    setBusy(true);
    try {
      const { downloadExcel } = await import("@/lib/excelExport");
      await downloadExcel(report.title, report.sheets);
      void logAction(`Exported Excel: ${report.title}`, {
        targetType: "export",
        changes: report.sheets.map((s) => `${s.name}: ${s.rows.length} rows`).join("; "),
      });
      toast.success("Excel exported");
      setOpen(false);
    } catch (error) {
      toast.error("Could not export Excel", { description: error instanceof Error ? error.message : "Try again." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        variant="outline"
        disabled={disabled}
        onClick={show}
        className="cursor-pointer rounded-xl"
        aria-label="Export Excel"
        title="Export Excel"
      >
        <FileSpreadsheet className="size-4" />
        <span className="hidden sm:inline">Export Excel</span>
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent className="sm:max-w-lg" showCloseButton={!busy}>
          <DialogTitle>Export Excel: {report?.title}</DialogTitle>
          <DialogDescription>
            Download all loaded records for this page&apos;s scope as an Excel workbook. Screen search, filters and
            pagination do not restrict this export.
          </DialogDescription>
          <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
            Attendance uses the loaded history window. Photos, activity, deliveries and usage may be limited to recent
            records. History limits and Nepal time are documented in the workbook.
          </p>
          <ul className="max-h-48 overflow-y-auto text-sm">
            {report?.sheets
              .filter((s) => s.name !== "Export info")
              .map((s) => (
                <li key={s.name} className="flex justify-between gap-3 border-b border-border py-1.5">
                  <span>{s.name}</span>
                  <span className="text-muted-foreground">{s.rows.length} rows</span>
                </li>
              ))}
          </ul>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => void download()}>
              {busy ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />}Download .xlsx
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
