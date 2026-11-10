import Link from "next/link";
import { Plus } from "lucide-react";

import { InvoiceStatusBadge } from "@/components/invoicing/invoice-status-badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCents, formatIsoUs } from "@/lib/invoicing";
import { INVOICE_STATUSES } from "@/lib/invoicing/status";
import {
  invoiceCountsByStatus,
  isInvoiceStatusParam,
  listInvoices,
} from "@/lib/queries/invoices";
import { invoiceStatusLabels } from "@/lib/validators/invoice";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Invoices",
};

type SearchParams = Promise<{ status?: string; q?: string; overdue?: string }>;

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { status: rawStatus, q: rawQ, overdue } = await searchParams;
  const status = isInvoiceStatusParam(rawStatus) ? rawStatus : undefined;
  const q = rawQ?.trim() || undefined;
  const overdueOnly = overdue === "1";

  const [rows, counts] = await Promise.all([
    listInvoices({ status, search: q, overdueOnly }),
    invoiceCountsByStatus(),
  ]);

  const totalAll = INVOICE_STATUSES.reduce((sum, s) => sum + counts[s], 0);
  const outstandingCents = rows
    .filter((r) => r.status === "issued" || r.status === "partially_paid")
    .reduce((sum, r) => sum + r.balanceDueCents, 0);

  function filterHref(
    next: { status?: string; overdue?: boolean },
    keepSearch = true,
  ): string {
    const qs = new URLSearchParams();
    if (next.status) qs.set("status", next.status);
    if (next.overdue) qs.set("overdue", "1");
    if (keepSearch && q) qs.set("q", q);
    const s = qs.toString();
    return s ? `/admin/invoices?${s}` : "/admin/invoices";
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
          <p className="text-sm text-muted-foreground">
            {totalAll} in total. {formatCents(outstandingCents)} outstanding in
            this view.
          </p>
        </div>
        <Button asChild variant="primary">
          <Link href="/admin/invoices/new">
            <Plus className="h-4 w-4" aria-hidden /> New invoice
          </Link>
        </Button>
      </div>

      <nav
        aria-label="Filter invoices"
        className="flex flex-wrap items-center gap-2"
      >
        <FilterPill href={filterHref({})} active={!status && !overdueOnly}>
          All ({totalAll})
        </FilterPill>
        {INVOICE_STATUSES.map((s) => (
          <FilterPill
            key={s}
            href={filterHref({ status: s })}
            active={status === s && !overdueOnly}
          >
            {invoiceStatusLabels[s]} ({counts[s]})
          </FilterPill>
        ))}
        <FilterPill href={filterHref({ overdue: true })} active={overdueOnly}>
          Overdue
        </FilterPill>
      </nav>

      <form
        action="/admin/invoices"
        method="get"
        className="flex flex-wrap items-center gap-2"
      >
        {status ? <input type="hidden" name="status" value={status} /> : null}
        {overdueOnly ? <input type="hidden" name="overdue" value="1" /> : null}
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search number, project line, or client…"
          aria-label="Search invoices"
          className="h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base placeholder:text-muted-foreground focus:border-brand-blue focus:outline-none sm:w-96 sm:text-sm"
        />
        <button
          type="submit"
          className="h-11 rounded-md border border-border bg-card px-4 text-sm hover:bg-foreground/[0.04]"
        >
          Search
        </button>
        {q ? (
          <Link
            href={filterHref({ status, overdue: overdueOnly }, false)}
            className="inline-flex h-11 items-center px-2 text-sm text-muted-foreground hover:text-foreground"
          >
            Clear
          </Link>
        ) : null}
      </form>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
          <p className="font-medium">
            {q ? `No invoices match "${q}".` : "No invoices here yet."}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {q || status || overdueOnly
              ? "Try a different filter."
              : "Start one, pick the unbilled work that goes on it, then issue it."}
          </p>
          {!q && !status && !overdueOnly ? (
            <div className="mt-4">
              <Button asChild variant="primary">
                <Link href="/admin/invoices/new">Start an invoice</Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {/* Mobile: card list (below md) */}
          <ul className="space-y-3 md:hidden">
            {rows.map((invoice) => (
              <li key={invoice.id}>
                <Link
                  href={`/admin/invoices/${invoice.id}`}
                  className="block rounded-lg border border-border bg-card p-4 active:bg-foreground/[0.03]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {invoice.number ?? "Draft"}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {invoice.clientName}
                      </p>
                    </div>
                    <InvoiceStatusBadge
                      status={invoice.status}
                      overdue={invoice.overdue}
                    />
                  </div>
                  <p className="mt-2 line-clamp-1 text-sm text-muted-foreground">
                    {invoice.title}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-3 text-sm">
                    <span className="text-muted-foreground">
                      {invoice.dueDate
                        ? `Due ${formatIsoUs(invoice.dueDate)}`
                        : "Not issued"}
                    </span>
                    <span className="tabular-nums">
                      {formatCents(invoice.totalCents)}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          {/* Desktop: table (md+) */}
          <div className="hidden rounded-lg border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead className="hidden lg:table-cell">Project</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((invoice) => (
                  <TableRow key={invoice.id}>
                    <TableCell className="whitespace-nowrap">
                      <Link
                        href={`/admin/invoices/${invoice.id}`}
                        className="font-medium hover:text-brand-blue"
                      >
                        {invoice.number ?? "Draft"}
                      </Link>
                    </TableCell>
                    <TableCell className="text-sm">
                      <Link
                        href={`/admin/clients/${invoice.clientId}`}
                        className="hover:text-brand-blue"
                      >
                        {invoice.clientName}
                      </Link>
                    </TableCell>
                    <TableCell className="hidden max-w-xs text-sm lg:table-cell">
                      <span className="line-clamp-1">{invoice.title}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {invoice.dueDate ? (
                        formatIsoUs(invoice.dueDate)
                      ) : (
                        <span className="text-muted-foreground">Not issued</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right text-sm tabular-nums">
                      {formatCents(invoice.totalCents)}
                    </TableCell>
                    <TableCell className="text-right text-sm tabular-nums">
                      {formatCents(invoice.balanceDueCents)}
                    </TableCell>
                    <TableCell>
                      <InvoiceStatusBadge
                        status={invoice.status}
                        overdue={invoice.overdue}
                      />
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

function FilterPill({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-11 items-center rounded-md border px-3 text-sm transition-colors ${
        active
          ? "border-brand-blue bg-brand-blue/10 text-brand-blue"
          : "border-border bg-card text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </Link>
  );
}
