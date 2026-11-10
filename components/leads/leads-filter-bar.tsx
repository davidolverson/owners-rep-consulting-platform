"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { leadStatusLabels } from "@/components/leads/lead-status-badge";
import {
  consultingLeadStatusLabels,
  consultingLeadStatuses,
  type ConsultingLeadStatus,
} from "@/lib/consulting-lead-status";
import type { Lead } from "@/lib/db/schema/leads";
import {
  NETWORK_LEAD_STATUSES,
  networkStatusLabel,
} from "@/lib/network-lead-status";
import { cn } from "@/lib/utils";

const remodelStatuses = ["new", "contacted", "quoted", "won", "lost"] as const;

export function LeadsFilterBar({
  counts,
  totalAll,
  mode = "remodel",
  consultingCounts,
}: {
  counts: Record<(typeof remodelStatuses)[number], number>;
  totalAll: number;
  mode?: "remodel" | "consulting" | "network" | "all";
  consultingCounts?: Record<ConsultingLeadStatus, number>;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const current =
    mode === "consulting" ? params.get("consultingStatus") : params.get("status");
  const q = params.get("q") ?? "";
  const kind = params.get("kind") ?? "";

  const link = (status: string | null) => {
    const sp = new URLSearchParams();
    if (mode === "consulting") {
      if (status) sp.set("consultingStatus", status);
    } else if (status) {
      sp.set("status", status);
    }
    if (q) sp.set("q", q);
    // Dropping kind here used to yank the operator out of the consulting
    // (or remodel) cut the moment they clicked a disposition chip.
    if (kind) sp.set("kind", kind);
    const qs = sp.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  if (mode === "consulting" && consultingCounts) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={link(null)}
          className={cn(
            "rounded-md border px-3 py-2.5 sm:py-1.5 text-sm transition-colors min-h-[44px] sm:min-h-0 inline-flex items-center",
            !current
              ? "border-brand-blue bg-brand-blue/[0.06] text-foreground"
              : "border-border bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          All <Badge variant="muted" className="ml-1">{totalAll}</Badge>
        </Link>
        {consultingLeadStatuses.map((s) => (
          <Link
            key={s}
            href={link(s)}
            className={cn(
              "rounded-md border px-3 py-2.5 sm:py-1.5 text-sm transition-colors min-h-[44px] sm:min-h-0 inline-flex items-center",
              current === s
                ? "border-brand-blue bg-brand-blue/[0.06] text-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {consultingLeadStatusLabels[s]}{" "}
            <Badge variant="muted" className="ml-1">
              {consultingCounts[s]}
            </Badge>
          </Link>
        ))}
      </div>
    );
  }

  /**
   * The network line borrows this column and narrows it.
   *
   * "Quoted" and "Won" are remodel funnel words that never happen to an
   * enquiry about somebody else's business, so they are not offered here at
   * all - and `lost` is shown as "Closed". The counts still come from the same
   * status tally, so a row sitting on a hidden value is simply not reachable
   * by chip, which is correct: the network line cannot put it there.
   * See lib/network-lead-status.ts.
   */
  const statusChips: readonly Lead["status"][] =
    mode === "network" ? NETWORK_LEAD_STATUSES : remodelStatuses;
  const statusChipLabel = (s: Lead["status"]) =>
    mode === "network"
      ? networkStatusLabel(s, leadStatusLabels)
      : leadStatusLabels[s];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        href={link(null)}
        className={cn(
          "rounded-md border px-3 py-2.5 sm:py-1.5 text-sm transition-colors min-h-[44px] sm:min-h-0 inline-flex items-center",
          !current
            ? "border-brand-blue bg-brand-blue/[0.06] text-foreground"
            : "border-border bg-card text-muted-foreground hover:text-foreground",
        )}
      >
        All <Badge variant="muted" className="ml-1">{totalAll}</Badge>
      </Link>
      {statusChips.map((s) => (
        <Link
          key={s}
          href={link(s)}
          className={cn(
            "rounded-md border px-3 py-2.5 sm:py-1.5 text-sm transition-colors min-h-[44px] sm:min-h-0 inline-flex items-center",
            current === s
              ? "border-brand-blue bg-brand-blue/[0.06] text-foreground"
              : "border-border bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          {statusChipLabel(s)}{" "}
          <Badge variant="muted" className="ml-1">
            {counts[s]}
          </Badge>
        </Link>
      ))}
    </div>
  );
}
