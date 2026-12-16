import { Building2, FolderKanban } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Consistent visual distinction for site and project names, without changing link behavior. */
export function EntityName({
  kind,
  children,
  className,
}: {
  kind: "site" | "project";
  children: ReactNode;
  className?: string;
}) {
  const Icon = kind === "site" ? Building2 : FolderKanban;
  const tone = kind === "site" ? "text-entity-site" : "text-entity-project";
  return (
    <span
      data-entity-kind={kind}
      className={cn("inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle", tone, className)}
      title={typeof children === "string" ? children : undefined}
    >
      <Icon aria-hidden="true" focusable="false" className="size-[1em] shrink-0 opacity-85" />
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}
