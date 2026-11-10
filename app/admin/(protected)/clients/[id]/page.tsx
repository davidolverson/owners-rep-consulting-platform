import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Plus } from "lucide-react";

import { ClientRowActions } from "@/components/invoicing/client-row-actions";
import { EngagementRowActions } from "@/components/invoicing/engagement-row-actions";
import { InvoiceStatusBadge } from "@/components/invoicing/invoice-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  hasPhoneConsent,
  phoneConsentLabel,
  type PhoneConsentRecord,
} from "@/lib/leads-display";
import {
  formatBps,
  formatCents,
  formatHours,
  formatIsoUs,
  isOverdue,
  multiplyHoursByRate,
  sumCents,
  todayIso,
} from "@/lib/invoicing";
import {
  clientBillingSummary,
  getClientWithEngagements,
  listClientInvoices,
} from "@/lib/queries/clients";
import { getUnbilledExpenses } from "@/lib/queries/expenses";
import { getUnbilledTimeEntries } from "@/lib/queries/time-entries";
import { engagementStatusLabels } from "@/lib/validators/engagement";

export const dynamic = "force-dynamic";

/**
 * TCPA. The consent line sits directly under the number, never as a footnote:
 * whoever reads this page is about to dial or text it. Consent attaches to the
 * NUMBER, so a row whose phone was corrected after the tick correctly reads as
 * call-only again.
 */
function ClientPhone({ record }: { record: PhoneConsentRecord }) {
  const consented = hasPhoneConsent(record);
  return (
    <div>
      <a
        href={`tel:${record.phone.replace(/[^\d+]/g, "")}`}
        className="text-brand-blue hover:underline"
      >
        {record.phone}
      </a>
      <p
        className={`mt-1 text-[11px] font-medium uppercase tracking-wide ${
          consented ? "text-brand-blue" : "text-brand-red"
        }`}
      >
        {phoneConsentLabel(record)}
      </p>
    </div>
  );
}

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { id } = await params;
  const found = await getClientWithEngagements(id);
  return { title: found ? found.client.displayName : "Client" };
}

export default async function ClientDetailPage({ params }: { params: Params }) {
  const { id } = await params;
  const found = await getClientWithEngagements(id);
  if (!found) notFound();

  const { client, engagements } = found;
  const [summary, invoiceRows, unbilledTime, unbilledExpenses] = await Promise.all([
    clientBillingSummary(id),
    listClientInvoices(id, 20),
    getUnbilledTimeEntries(id),
    getUnbilledExpenses(id),
  ]);

  const today = todayIso();

  /**
   * Per-engagement unbilled totals, folded from the same rows the invoice
   * builder reads. One source, so this figure and the builder's preview can
   * never disagree.
   */
  const unbilledByEngagement = new Map<
    string,
    { hoursHundredths: number; laborCents: number; expenseCents: number }
  >();
  function bucket(engagementId: string) {
    let entry = unbilledByEngagement.get(engagementId);
    if (!entry) {
      entry = { hoursHundredths: 0, laborCents: 0, expenseCents: 0 };
      unbilledByEngagement.set(engagementId, entry);
    }
    return entry;
  }
  for (const entry of unbilledTime) {
    const b = bucket(entry.engagementId);
    b.hoursHundredths += entry.hoursHundredths;
    b.laborCents = sumCents([
      b.laborCents,
      multiplyHoursByRate(
        entry.hoursHundredths,
        entry.rateCentsOverride ?? entry.engagementHourlyRateCents,
      ),
    ]);
  }
  for (const expense of unbilledExpenses) {
    const b = bucket(expense.engagementId);
    b.expenseCents = sumCents([b.expenseCents, expense.amountCents]);
  }

  const addressLines = [
    client.streetLine1,
    client.streetLine2,
    [client.city, client.state, client.postalCode].filter(Boolean).join(" "),
    client.country,
  ].filter((line): line is string => Boolean(line && line.trim()));

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/clients">
            <ArrowLeft className="h-4 w-4" aria-hidden /> All clients
          </Link>
        </Button>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {client.displayName}
          </h1>
          <p className="text-sm text-muted-foreground">
            {client.contactName}
            {client.companyName ? ` · ${client.companyName}` : ""}
          </p>
          {client.archived ? <Badge variant="muted">Archived</Badge> : null}
        </div>
        <ClientRowActions id={client.id} archived={client.archived} />
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Unbilled time</CardDescription>
            <CardTitle className="text-xl">
              {formatHours(summary.unbilledHoursHundredths)} h
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Unbilled expenses</CardDescription>
            <CardTitle className="text-xl">
              {formatCents(summary.unbilledExpenseCents)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Owed to you</CardDescription>
            <CardTitle className="text-xl">
              {formatCents(summary.outstandingCents)}
            </CardTitle>
          </CardHeader>
        </Card>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Engagements</CardTitle>
              <CardDescription>
                One per named piece of work. Each carries its own rate.
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/clients/${id}/engagements/new`}>
                <Plus className="h-4 w-4" aria-hidden /> Add
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {engagements.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-8 text-center">
                <p className="font-medium">No engagements yet.</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  You log time and expenses against an engagement, not against
                  the client directly.
                </p>
                <div className="mt-4">
                  <Button asChild variant="primary" size="sm">
                    <Link href={`/admin/clients/${id}/engagements/new`}>
                      Add the first engagement
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {engagements.map((engagement) => {
                  const unbilled = unbilledByEngagement.get(engagement.id);
                  return (
                    <li
                      key={engagement.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/admin/clients/${id}/engagements/${engagement.id}`}
                          className="font-medium hover:text-brand-blue"
                        >
                          {engagement.title}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {formatCents(engagement.hourlyRateCents)}/hr ·{" "}
                          {formatBps(engagement.expenseMarkupBps)} markup · Net{" "}
                          {engagement.defaultTermsNetDays} ·{" "}
                          {engagementStatusLabels[engagement.status]}
                        </p>
                        <p className="mt-1 text-sm">
                          {unbilled ? (
                            <>
                              <span className="font-medium">
                                {formatHours(unbilled.hoursHundredths)} h
                              </span>{" "}
                              <span className="text-muted-foreground">
                                ({formatCents(unbilled.laborCents)})
                              </span>
                              {unbilled.expenseCents !== 0 ? (
                                <>
                                  {" + "}
                                  <span className="font-medium">
                                    {formatCents(unbilled.expenseCents)}
                                  </span>{" "}
                                  <span className="text-muted-foreground">
                                    expenses
                                  </span>
                                </>
                              ) : null}{" "}
                              <span className="text-muted-foreground">
                                waiting to be billed
                              </span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">
                              Nothing unbilled.
                            </span>
                          )}
                        </p>
                      </div>
                      <EngagementRowActions
                        clientId={id}
                        id={engagement.id}
                        status={engagement.status}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Bill to</CardTitle>
            <CardDescription>What prints on the invoice.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <p className="font-medium">{client.contactName}</p>
              {client.companyName ? <p>{client.companyName}</p> : null}
              {addressLines.length > 0 ? (
                addressLines.map((line) => <p key={line}>{line}</p>)
              ) : (
                <p className="text-brand-red">
                  No billing address yet. An invoice can&apos;t be issued
                  without one.
                </p>
              )}
            </div>
            {client.email ? (
              <p>
                <a
                  href={`mailto:${client.email}`}
                  className="break-all text-brand-blue hover:underline"
                >
                  {client.email}
                </a>
              </p>
            ) : (
              <p className="text-muted-foreground">
                No email, so invoices can&apos;t be emailed to them.
              </p>
            )}
            {client.phone ? (
              <ClientPhone
                record={{
                  phone: client.phone,
                  consentAt: client.consentAt,
                  consentPhone: client.consentPhone,
                }}
              />
            ) : null}
            {client.notes ? (
              <div className="border-t border-border pt-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Private notes
                </p>
                <p className="mt-1 whitespace-pre-wrap">{client.notes}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Invoices</CardTitle>
            <CardDescription>Newest first.</CardDescription>
          </div>
          <Button asChild variant="primary" size="sm">
            <Link href={`/admin/invoices/new?client=${id}`}>
              <Plus className="h-4 w-4" aria-hidden /> New invoice
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {invoiceRows.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              No invoices for this client yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {invoiceRows.map((invoice) => (
                <li
                  key={invoice.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/admin/invoices/${invoice.id}`}
                      className="font-medium hover:text-brand-blue"
                    >
                      {invoice.number ?? "Draft"} · {invoice.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {invoice.issueDate
                        ? `Issued ${formatIsoUs(invoice.issueDate)}`
                        : "Not issued"}
                      {invoice.dueDate ? ` · Due ${formatIsoUs(invoice.dueDate)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm tabular-nums">
                      {formatCents(invoice.totalCents)}
                    </span>
                    <InvoiceStatusBadge
                      status={invoice.status}
                      overdue={isOverdue(
                        { status: invoice.status, dueDate: invoice.dueDate },
                        today,
                      )}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
