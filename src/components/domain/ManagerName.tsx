"use client";

import { UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { useLiveStore } from "@/lib/store";
import { cn } from "@/lib/utils";

function normalizeName(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Renders a site/project manager name with a distinct highlight and, when the
 * name matches a crew profile, links directly to `/crew/<id>`.
 */
export function ManagerName({
  name,
  prefix = "Managed by",
  emptyLabel = "No manager set",
  insideLink = false,
  className,
}: {
  name?: string;
  prefix?: string;
  emptyLabel?: string;
  insideLink?: boolean;
  className?: string;
}) {
  const { crew } = useLiveStore();
  const router = useRouter();
  const trimmed = name?.trim() ?? "";

  if (!trimmed) {
    return (
      <span className={cn("inline-flex min-w-0 max-w-full items-center gap-1.5 text-muted-foreground", className)}>
        <UserRound className="size-3.5 shrink-0 opacity-70" />
        <span className="truncate">{emptyLabel}</span>
      </span>
    );
  }

  const normalized = normalizeName(trimmed);
  const matches = crew.filter(person => normalizeName(person.name) === normalized);
  const person = matches.find(p => p.status !== "deactivated") ?? matches[0];

  const badgeClasses =
    "inline-flex min-w-0 max-w-full cursor-pointer items-center rounded-md bg-primary/10 px-1.5 py-0.5 font-semibold text-primary transition-colors hover:bg-primary/20 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <span className={cn("inline-flex min-w-0 max-w-full items-center gap-1.5 text-muted-foreground", className)}>
      <UserRound className="size-3.5 shrink-0" />
      {prefix && <span className="shrink-0">{prefix}</span>}
      {person ? (
        insideLink ? (
          <button
            type="button"
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              router.push(`/crew/${person.id}`);
            }}
            title={`View ${person.name}'s profile`}
            className={badgeClasses}
          >
            <span className="truncate">{trimmed}</span>
          </button>
        ) : (
          <Link href={`/crew/${person.id}`} title={`View ${person.name}'s profile`} className={badgeClasses}>
            <span className="truncate">{trimmed}</span>
          </Link>
        )
      ) : (
        <span
          title="No matching crew profile"
          className="inline-flex min-w-0 max-w-full items-center rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground"
        >
          <span className="truncate">{trimmed}</span>
        </span>
      )}
    </span>
  );
}
