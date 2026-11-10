import Link from "next/link";
import { Suspense } from "react";

import {
  ConsultingLeadStatusBadge,
  LeadStatusBadge,
} from "@/components/leads/lead-status-badge";
import { LeadsFilterBar } from "@/components/leads/leads-filter-bar";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  formatLeadSource,
  isConsultingLead,
  leadBusinessLine,
  isReferralSource,
} from "@/lib/leads-display";
import { isNetworkKey, NETWORK_DISPLAY_NAMES } from "@/lib/network";
import {
  isConsultingStatusParam,
  isLeadKind,
  isLeadStatus,
  leadCountsByConsultingStatus,
  leadCountsByStatus,
  listLeads,
} from "@/lib/queries/leads";
import { serviceLabels } from "@/lib/validators/lead";
import {
  budgetLabels,
  timelineLabels,
} from "@/lib/validators/lead";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Leads",
};

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

type SearchParams = Promise<{
  status?: string;
  consultingStatus?: string;
  q?: string;
  kind?: string;
}>;

const KIND_TABS = [
  { key: undefined, label: "All lines" },
  { key: "remodel" as const, label: "Remodel" },
  { key: "consulting" as const, label: "Consulting" },
  { key: "network" as const, label: "Network" },
];

/**
 * The destination badge, and the reason the rows below branch at all.
 *
 * service_type, project_location and estimated_budget are NOT NULL, so a
 * network enquiry stores fixed sentinels in them (NETWORK_LEAD_SENTINELS).
 * Rendering those columns would put three answers nobody gave on the screen -
 * a service, a location and a budget - and on this table they would look
 * exactly like answers somebody did give. Both layouts branch before printing
 * them.
 */
function NetworkDestination({
  networkInterestKey,
}: {
  networkInterestKey: string | null;
}) {
  if (!networkInterestKey) return null;
  const name = isNetworkKey(networkInterestKey)
    ? NETWORK_DISPLAY_NAMES[networkInterestKey]
    : networkInterestKey;
  return <Badge variant="muted">{name}</Badge>;
}

export default async function LeadsListPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const {
    status: rawStatus,
    consultingStatus: rawConsultingStatus,
    q: rawQ,
    kind: rawKind,
  } = await searchParams;
  const kind = isLeadKind(rawKind) ? rawKind : undefined;
  const filter = kind === "consulting" ? undefined : isLeadStatus(rawStatus) ? rawStatus : undefined;
  const consultingFilter =
    kind === "consulting" && isConsultingStatusParam(rawConsultingStatus)
      ? rawConsultingStatus
      : undefined;
  const q = rawQ?.trim() || undefined;

  const [rows, counts, consultingCounts] = await Promise.all([
    listLeads({
      status: filter,
      consultingStatus: consultingFilter,
      kind,
      q,
    }),
    leadCountsByStatus(kind === "consulting" ? undefined : kind),
    kind === "consulting" ? leadCountsByConsultingStatus() : Promise.resolve(null),
  ]);

  /** Preserve the other filters when switching business line. */
  function kindHref(
    next: "remodel" | "consulting" | "network" | undefined,
  ): string {
    const sp = new URLSearchParams();
    // Status vocabularies differ by line — do not carry remodel "quoted"
    // into consulting or a consulting disposition into remodel.
    if (q) sp.set("q", q);
    if (next) sp.set("kind", next);
    const qs = sp.toString();
    return qs ? `/admin/leads?${qs}` : "/admin/leads";
  }

  const totalAll =
    kind === "consulting" && consultingCounts
      ? Object.values(consultingCounts).reduce((a, b) => a + b, 0)
      : counts.new + counts.contacted + counts.quoted + counts.won + counts.lost;

  const filterMode =
    kind === "consulting"
      ? "consulting"
      : kind === "remodel"
        ? "remodel"
        : kind === "network"
          ? "network"
          : "all";

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-6 py-10">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Leads</h1>
        <p className="text-sm text-muted-foreground">
          Most recent first. {totalAll} total
          {kind === "consulting"
            ? " on the consulting line."
            : kind === "remodel"
              ? " on the remodel line."
              : kind === "network"
                ? " on the network line."
                : "."}
        </p>
      </div>

      {/* Business line. Two lines share one table, so this is the first cut
          Alex makes: remodel quotes and consulting engagements get answered
          differently. Links, not a client component - it survives no-JS and
          keeps the URL shareable. */}
      <nav aria-label="Business line" className="flex flex-wrap gap-2">
        {KIND_TABS.map((tab) => {
          const active = kind === tab.key;
          return (
            <Link
              key={tab.label}
              href={kindHref(tab.key)}
              aria-current={active ? "page" : undefined}
              className={`inline-flex h-9 items-center rounded-md border px-3 text-sm transition-colors ${
                active
                  ? "border-brand-blue bg-brand-blue/10 text-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <Suspense fallback={null}>
        <LeadsFilterBar
          counts={counts}
          totalAll={totalAll}
          mode={filterMode}
          consultingCounts={consultingCounts ?? undefined}
        />
      </Suspense>

      <form
        action="/admin/leads"
        method="get"
        className="flex flex-wrap items-center gap-2"
      >
        {filter ? (
          <input type="hidden" name="status" value={filter} />
        ) : null}
        {consultingFilter ? (
          <input
            type="hidden"
            name="consultingStatus"
            value={consultingFilter}
          />
        ) : null}
        {kind ? <input type="hidden" name="kind" value={kind} /> : null}
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search name, email, or address…"
          aria-label="Search leads"
          className="w-full sm:w-80 h-11 rounded-md border border-border bg-card px-3 py-2 text-base sm:text-sm placeholder:text-muted-foreground focus:outline-none focus:border-brand-blue"
        />
        <button
          type="submit"
          className="rounded-md border border-border bg-card px-4 h-11 text-sm hover:bg-foreground/[0.04]"
        >
          Search
        </button>
        {q ? (
          <Link
            href={(() => {
              const sp = new URLSearchParams();
              if (filter) sp.set("status", filter);
              if (consultingFilter) sp.set("consultingStatus", consultingFilter);
              if (kind) sp.set("kind", kind);
              const qs = sp.toString();
              return qs ? `/admin/leads?${qs}` : "/admin/leads";
            })()}
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            Clear
          </Link>
        ) : null}
      </form>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
          <p className="font-medium">
            {q ? `No leads match "${q}".` : "No leads yet."}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {q
              ? "Try a different name, email, or address fragment."
              : consultingFilter
                ? `No consulting leads with disposition "${consultingFilter}". Try a different filter.`
                : filter
                  ? `No leads with status "${filter}". Try a different filter.`
                  : "When someone submits the inquiry form, they'll show up here."}
          </p>
        </div>
      ) : (
        <>
          {/* Mobile: card list (below md) */}
          <ul className="space-y-3 md:hidden">
            {rows.map((lead) => (
              <li key={lead.id}>
                <Link
                  href={`/admin/leads/${lead.id}`}
                  className="block rounded-lg border border-border bg-card p-4 active:bg-foreground/[0.03]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium truncate">{lead.fullName}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {lead.email}
                      </p>
                    </div>
                    {isConsultingLead(lead.leadKind) ? (
                      <ConsultingLeadStatusBadge status={lead.consultingStatus} />
                    ) : (
                      <LeadStatusBadge status={lead.status} />
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    {leadBusinessLine(lead.leadKind) === "consulting" ? (
                      <Badge variant="default">Consulting</Badge>
                    ) : null}
                    {leadBusinessLine(lead.leadKind) === "network" ? (
                      <>
                        <Badge variant="default">Network</Badge>
                        <NetworkDestination
                          networkInterestKey={lead.networkInterestKey}
                        />
                      </>
                    ) : (
                      <>
                        <Badge variant="muted">
                          {serviceLabels[lead.serviceType]}
                        </Badge>
                        <span className="text-muted-foreground">
                          {budgetLabels[lead.estimatedBudget]}
                        </span>
                      </>
                    )}
                    <span aria-hidden className="text-muted-foreground/50">·</span>
                    <span className="text-muted-foreground">
                      {timelineLabels[lead.preferredTimeline]}
                    </span>
                  </div>
                  {leadBusinessLine(lead.leadKind) === "network" ? null : (
                    <p className="mt-2 text-xs text-muted-foreground line-clamp-1">
                      {lead.projectLocation}
                    </p>
                  )}
                  <div className="mt-2 flex items-center gap-2">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground/80">
                      {dateFmt.format(lead.createdAt)}
                    </p>
                    {isReferralSource(lead.source) ? (
                      <Badge variant="muted" className="text-[10px]">
                        {formatLeadSource(lead.source)}
                      </Badge>
                    ) : null}
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          {/* Desktop: table (md+) */}
          <div className="hidden md:block rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Received</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Project</TableHead>
                  <TableHead>Budget</TableHead>
                  <TableHead className="hidden lg:table-cell">Timeline</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((lead) => (
                  <TableRow key={lead.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      <Link
                        href={`/admin/leads/${lead.id}`}
                        className="hover:text-foreground"
                      >
                        {dateFmt.format(lead.createdAt)}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/admin/leads/${lead.id}`}
                        className="block font-medium hover:text-brand-blue"
                      >
                        {lead.fullName}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {lead.email}
                      </span>
                      {isReferralSource(lead.source) ? (
                        <span className="mt-1 inline-block text-[11px] text-brand-blue">
                          {formatLeadSource(lead.source)}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <span className="flex flex-wrap items-center gap-1">
                        {leadBusinessLine(lead.leadKind) === "consulting" ? (
                          <Badge variant="default">Consulting</Badge>
                        ) : null}
                        {leadBusinessLine(lead.leadKind) === "network" ? (
                          <>
                            <Badge variant="default">Network</Badge>
                            <NetworkDestination
                              networkInterestKey={lead.networkInterestKey}
                            />
                          </>
                        ) : (
                          <Badge variant="muted">
                            {serviceLabels[lead.serviceType]}
                          </Badge>
                        )}
                      </span>
                      {leadBusinessLine(lead.leadKind) === "network" ? null : (
                        <p className="mt-1 text-xs text-muted-foreground line-clamp-1">
                          {lead.projectLocation}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {leadBusinessLine(lead.leadKind) === "network" ? (
                        <span className="text-muted-foreground">Not asked</span>
                      ) : (
                        budgetLabels[lead.estimatedBudget]
                      )}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell text-sm">
                      {timelineLabels[lead.preferredTimeline]}
                    </TableCell>
                    <TableCell>
                      {isConsultingLead(lead.leadKind) ? (
                        <ConsultingLeadStatusBadge
                          status={lead.consultingStatus}
                        />
                      ) : (
                        <LeadStatusBadge status={lead.status} />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </main>
  );
}
