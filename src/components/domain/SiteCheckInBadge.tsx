export function SiteCheckInBadge({ current, previous }: { current: boolean; previous: boolean }) {
  if (!current && !previous) return null;
  return <span className={current ? "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-bold text-success" : "shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground"}>
    {current && <span className="size-1.5 rounded-full bg-success" />}
    {current ? "Checked in" : "Last checked in"}
  </span>;
}
