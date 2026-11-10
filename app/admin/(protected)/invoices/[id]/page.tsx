import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { ArrowLeft, Download, Printer } from "lucide-react";

import { InvoiceActions } from "@/components/invoicing/invoice-actions";
import { InvoiceBuilder } from "@/components/invoicing/invoice-builder";
import { InvoiceStatusBadge } from "@/components/invoicing/invoice-status-badge";
import {
  ManualLineForm,
  RemoveManualLineButton,
} from "@/components/invoicing/manual-line-form";
import {
  DeletePaymentButton,
  PaymentForm,
} from "@/components/invoicing/payment-form";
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
  balanceDueCents,
  daysPastDue,
  formatBps,
  formatCents,
  formatHours,
  formatIsoLong,
  formatIsoUs,
  groupForDisplay,
  hoursSummary,
  isOverdue,
  publicInvoiceUrl,
  renderPaymentBlock,
  todayIso,
  type DraftLine,
  type UnitLabel,
} from "@/lib/invoicing";
import { getInvoiceForAdmin } from "@/lib/queries/invoices";
import { listExpenses } from "@/lib/queries/expenses";
import { listTimeEntries } from "@/lib/queries/time-entries";
import { assertIssuable, paymentMethodLabels } from "@/lib/validators/invoice";

export const dynamic = "force-dynamic";

/** Instants (sent_at) get Intl; calendar dates never do - see lib/invoicing/dates.ts. */
const sentAtFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { id } = await params;
  const found = await getInvoiceForAdmin(id);
  return { title: found ? (found.invoice.number ?? "Draft invoice") : "Invoice" };
}

/** The persisted row narrowed back into the pure shape the math module uses. */
function toDraftLine(row: {
  sortOrder: number;
  kind: DraftLine["kind"];
  groupKey: string;
  groupLabel: string;
  lineDate: string | null;
  description: string;
  quantityHundredths: number;
  unitLabel: string;
  unitRateCents: number;
  amountCents: number;
  engagementId: string | null;
  sourceTimeEntryId: string | null;
  sourceExpenseId: string | null;
}): DraftLine {
  const unitLabel: UnitLabel = row.unitLabel === "hr" ? "hr" : "ea";
  return { ...row, unitLabel };
}

export default async function InvoiceDetailPage({ params }: { params: Params }) {
  const { id } = await params;
  const found = await getInvoiceForAdmin(id);
  if (!found) notFound();

  const { invoice, client, lines, payments } = found;
  const today = todayIso();
  const overdue = isOverdue(
    { status: invoice.status, dueDate: invoice.dueDate },
    today,
  );
  const draftLines = lines.map(toDraftLine);
  const groups = groupForDisplay(draftLines);
  const hours = hoursSummary(draftLines);
  const balance = balanceDueCents(invoice.totalCents, invoice.amountPaidCents);
  const isDraft = invoice.status === "draft";

  // Only a draft can be issued, so only a draft is worth checking.
  const readiness = isDraft
    ? assertIssuable(
        {
          status: invoice.status,
          issueDate: invoice.issueDate,
          termsNetDays: invoice.termsNetDays,
          markupBps: invoice.markupBps,
          markupBaseCents: invoice.markupBaseCents,
          paymentInstructions: invoice.paymentInstructions,
        },
        {
          contactName: client.contactName,
          streetLine1: client.streetLine1,
          city: client.city,
          state: client.state,
          postalCode: client.postalCode,
          email: client.email,
        },
        draftLines,
      )
    : null;

  // The builder needs everything unbilled for this client PLUS whatever is
  // already on this draft, so unticking is possible.
  const [allEntries, allExpenses] = isDraft
    ? await Promise.all([
        listTimeEntries({ clientId: invoice.clientId, limit: 500 }),
        listExpenses({ clientId: invoice.clientId, limit: 500 }),
      ])
    : [[], []];

  const builderEntries = allEntries
    .filter((e) => e.billable && (e.invoiceId === null || e.invoiceId === id))
    .map((e) => ({
      id: e.id,
      engagementId: e.engagementId,
      engagementTitle: e.engagementTitle,
      engagementHourlyRateCents: e.engagementHourlyRateCents,
      workDate: e.workDate,
      description: e.description,
      hoursHundredths: e.hoursHundredths,
      rateCentsOverride: e.rateCentsOverride,
      onThisInvoice: e.invoiceId === id,
    }));
  const builderExpenses = allExpenses
    .filter((e) => e.billable && (e.invoiceId === null || e.invoiceId === id))
    .map((e) => ({
      id: e.id,
      engagementId: e.engagementId,
      engagementTitle: e.engagementTitle,
      expenseDate: e.expenseDate,
      description: e.description,
      vendor: e.vendor,
      amountCents: e.amountCents,
      markupApplies: e.markupApplies,
      onThisInvoice: e.invoiceId === id,
    }));

  /**
   * The draft's manual rows, in the shape buildInvoiceLines takes. The builder
   * previews with the SAME inputs the action will re-read, so the running total
   * on screen and the total that gets persisted cannot disagree.
   */
  const builderManualLines = draftLines
    .filter((line) => line.kind === "discount" || line.kind === "adjustment")
    .map((line) => ({
      kind: line.kind === "discount" ? ("discount" as const) : ("adjustment" as const),
      label: line.groupLabel,
      description: line.description,
      lineDate: line.lineDate,
      amountCents: line.amountCents,
    }));

  const publicUrl = invoice.publicToken
    ? publicInvoiceUrl(invoice.publicToken)
    : null;

  const billToLines = [
    invoice.billToStreetLine1 ?? client.streetLine1,
    invoice.billToStreetLine2 ?? client.streetLine2,
    [
      invoice.billToCity ?? client.city,
      invoice.billToState ?? client.state,
      invoice.billToPostalCode ?? client.postalCode,
    ]
      .filter(Boolean)
      .join(" "),
  ].filter((line): line is string => Boolean(line && line.trim()));

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/invoices">
            <ArrowLeft className="h-4 w-4" aria-hidden /> All invoices
          </Link>
        </Button>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {invoice.number ?? "Draft invoice"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {invoice.title} ·{" "}
            <Link
              href={`/admin/clients/${invoice.clientId}`}
              className="text-brand-blue hover:underline"
            >
              {client.displayName}
            </Link>
          </p>
          <InvoiceStatusBadge status={invoice.status} overdue={overdue} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isDraft ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/invoices/${id}/edit`}>Edit details</Link>
            </Button>
          ) : null}
          {/* The ONLY way into the printable document. Without this link,
              Ctrl+P on this screen prints the admin chrome - cards, buttons and
              the private internal-notes block - and a draft could never be seen
              as a document before it was issued. The wording matches the step in
              /admin/help. */}
          <Button asChild variant="outline" size="sm">
            <Link href={`/admin/invoices/${id}/print`}>
              <Printer className="h-4 w-4" aria-hidden /> Preview / print
            </Link>
          </Button>
          {lines.length > 0 ? (
            <Button asChild variant="outline" size="sm">
              <a href={`/admin/invoices/${id}/export`}>
                <Download className="h-4 w-4" aria-hidden /> CSV
              </a>
            </Button>
          ) : null}
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>What you can do</CardTitle>
        </CardHeader>
        <CardContent>
          <InvoiceActions
            id={id}
            status={invoice.status}
            hasLink={Boolean(invoice.publicToken)}
            publicUrl={publicUrl}
            clientEmail={invoice.billToEmail ?? client.email}
            lineCount={lines.length}
          />
        </CardContent>
      </Card>

      {readiness && !readiness.ok ? (
        <div className="rounded-lg border border-brand-red bg-brand-red/5 p-4">
          <p className="text-sm font-medium text-brand-red">
            Before this can be issued:
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-brand-red">
            {readiness.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {readiness && readiness.warnings.length > 0 ? (
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-medium">Worth knowing:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {readiness.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Bill to</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">
              {invoice.billToContactName ?? client.contactName}
            </p>
            {(invoice.billToCompany ?? client.companyName) ? (
              <p>{invoice.billToCompany ?? client.companyName}</p>
            ) : null}
            {billToLines.map((line) => (
              <p key={line}>{line}</p>
            ))}
            {(invoice.billToEmail ?? client.email) ? (
              <p className="break-all text-muted-foreground">
                {invoice.billToEmail ?? client.email}
              </p>
            ) : null}
            {isDraft ? (
              <p className="pt-2 text-xs text-muted-foreground">
                Copied onto the invoice and frozen when you issue it.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Dates and terms</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Field label="Invoice date">
              {invoice.issueDate ? formatIsoLong(invoice.issueDate) : "Not issued"}
            </Field>
            <Field label="Terms">Net {invoice.termsNetDays}</Field>
            <Field label="Due">
              {invoice.dueDate ? (
                <>
                  {formatIsoLong(invoice.dueDate)}
                  {overdue ? (
                    <span className="ml-2 text-brand-red">
                      {daysPastDue(invoice.dueDate, today)} days past due
                    </span>
                  ) : null}
                </>
              ) : (
                "Worked out when you issue it"
              )}
            </Field>
            <Field label="Expense markup">{formatBps(invoice.markupBps)}</Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Client link</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {publicUrl ? (
              <>
                <p className="break-all font-mono text-xs">{publicUrl}</p>
                <p className="text-muted-foreground">
                  {invoice.publicViewCount === 0
                    ? "Not opened yet."
                    : `Opened ${invoice.publicViewCount} ${
                        invoice.publicViewCount === 1 ? "time" : "times"
                      }.`}
                </p>
                <Button asChild variant="ghost" size="sm">
                  <a href={publicUrl} target="_blank" rel="noreferrer">
                    Open what the client sees
                  </a>
                </Button>
              </>
            ) : (
              <p className="text-muted-foreground">
                {isDraft
                  ? "A link is made when you issue this."
                  : "No live link. Make a new one above if the client needs it."}
              </p>
            )}
            {invoice.sentAt ? (
              <p className="border-t border-border pt-2 text-muted-foreground">
                Sent {sentAtFmt.format(invoice.sentAt)}
                {invoice.sentToEmail ? ` to ${invoice.sentToEmail}` : ""}
              </p>
            ) : null}
            {invoice.voidedAt ? (
              <p className="border-t border-border pt-2 text-brand-red">
                Voided: {invoice.voidReason}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Lines</CardTitle>
            <CardDescription>
              Exactly what prints, in this order.
            </CardDescription>
          </div>
          {isDraft ? <ManualLineForm invoiceId={id} /> : null}
        </CardHeader>
        <CardContent>
          {lines.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              Nothing on this invoice yet. Pick the work below.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Date
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Product or service
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Description
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      Qty
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      Rate
                    </th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">
                      Amount
                    </th>
                    {isDraft ? <th scope="col" className="py-2" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {groups.map((group) => (
                    <Fragment key={group.key}>
                      {group.rows.map((row, index) => {
                        const persisted = lines.find(
                          (l) => l.sortOrder === row.sortOrder,
                        );
                        const manual =
                          row.kind === "discount" || row.kind === "adjustment";
                        return (
                          <tr
                            key={`${group.key}-${row.sortOrder}`}
                            className="border-b border-border/60 align-top"
                          >
                            <td className="whitespace-nowrap py-2 pr-3">
                              {row.lineDate ? formatIsoUs(row.lineDate) : ""}
                            </td>
                            <td className="py-2 pr-3">
                              {index === 0 ? group.label : ""}
                            </td>
                            <td className="py-2 pr-3 text-muted-foreground">
                              {row.description}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {formatHours(row.quantityHundredths)}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {formatCents(row.unitRateCents)}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {formatCents(row.amountCents)}
                            </td>
                            {isDraft ? (
                              <td className="py-2 text-right">
                                {manual && persisted ? (
                                  <RemoveManualLineButton
                                    invoiceId={id}
                                    lineId={persisted.id}
                                  />
                                ) : null}
                              </td>
                            ) : null}
                          </tr>
                        );
                      })}
                      {group.showSubtotal ? (
                        <tr className="border-b border-border font-medium">
                          <td className="py-2 pr-3" />
                          <td className="py-2 pr-3">Subtotal</td>
                          <td className="py-2 pr-3" />
                          <td className="py-2 pr-3" />
                          <td className="py-2 pr-3" />
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {formatCents(group.subtotalCents)}
                          </td>
                          {isDraft ? <td className="py-2" /> : null}
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <dl className="mt-6 space-y-1.5 border-t border-border pt-4 text-sm sm:ml-auto sm:max-w-sm">
            <TotalRow
              label="Expenses"
              value={formatCents(invoice.expenseSubtotalCents)}
            />
            {invoice.markupCents !== 0 ? (
              <TotalRow
                label={`Markup ${formatBps(invoice.markupBps)}`}
                value={formatCents(invoice.markupCents)}
              />
            ) : null}
            <TotalRow
              label={`Consulting (${formatHours(invoice.laborHoursHundredths)} h)`}
              value={formatCents(invoice.laborSubtotalCents)}
            />
            {invoice.discountCents !== 0 ? (
              <TotalRow
                label="Discounts"
                value={formatCents(invoice.discountCents)}
              />
            ) : null}
            {invoice.adjustmentCents !== 0 ? (
              <TotalRow
                label="Adjustments"
                value={formatCents(invoice.adjustmentCents)}
              />
            ) : null}
            <div className="flex items-baseline justify-between border-t border-border pt-2 text-base font-semibold">
              <dt>Total</dt>
              <dd className="tabular-nums">{formatCents(invoice.totalCents)}</dd>
            </div>
            {invoice.amountPaidCents !== 0 ? (
              <>
                <TotalRow
                  label="Received"
                  value={formatCents(invoice.amountPaidCents)}
                />
                <div className="flex items-baseline justify-between text-base font-semibold">
                  <dt>Balance due</dt>
                  <dd className="tabular-nums">{formatCents(balance)}</dd>
                </div>
              </>
            ) : null}
          </dl>

          {hours.rows.length > 1 ? (
            <div className="mt-6 border-t border-border pt-4">
              <h2 className="text-sm font-semibold tracking-tight">
                Hours by engagement
              </h2>
              <ul className="mt-2 space-y-1 text-sm">
                {hours.rows.map((row) => (
                  <li
                    key={row.label}
                    className="flex items-baseline justify-between gap-4"
                  >
                    <span className="text-muted-foreground">{row.label}</span>
                    <span className="tabular-nums">
                      {formatHours(row.hoursHundredths)} h ·{" "}
                      {formatCents(row.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {isDraft ? (
        <Card>
          <CardHeader>
            <CardTitle>Pick the work</CardTitle>
            <CardDescription>
              Everything unbilled for {client.displayName}. Tick what belongs on
              this invoice and the totals move with you.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <InvoiceBuilder
              invoiceId={id}
              clientId={invoice.clientId}
              markupBps={invoice.markupBps}
              timeEntries={builderEntries}
              expenses={builderExpenses}
              manualLines={builderManualLines}
            />
          </CardContent>
        </Card>
      ) : null}

      {!isDraft && invoice.status !== "void" ? (
        <Card>
          <CardHeader>
            <CardTitle>Payments</CardTitle>
            <CardDescription>
              Recording money here is what marks an invoice paid. There is no
              other way, on purpose.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {payments.length > 0 ? (
              <ul className="divide-y divide-border">
                {payments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-2 first:pt-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {formatIsoUs(payment.receivedDate)} ·{" "}
                        {formatCents(payment.amountCents)}
                        {payment.amountCents < 0 ? (
                          <Badge variant="destructive" className="ml-2">
                            Reversal
                          </Badge>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {paymentMethodLabels[payment.method]}
                        {payment.reference ? ` · ${payment.reference}` : ""}
                        {payment.note ? ` · ${payment.note}` : ""}
                      </p>
                    </div>
                    <DeletePaymentButton invoiceId={id} paymentId={payment.id} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nothing received yet.
              </p>
            )}
            <div className="border-t border-border pt-4">
              <PaymentForm
                invoiceId={id}
                balanceDueCents={balance}
                todayIso={today}
              />
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Ways to pay</CardTitle>
          <CardDescription>
            Frozen onto the invoice when it is issued, so changing your details
            later never rewrites a document a client already has.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="whitespace-pre-wrap">
            {renderPaymentBlock({
              paymentInstructions: invoice.paymentInstructions,
              payToName: invoice.payToName,
              fromEmail: invoice.fromEmail,
              fromPhone: invoice.fromPhone,
            })}
          </p>
          {invoice.payUrl ? (
            <p className="break-all text-muted-foreground">
              Pay link: {invoice.payUrl}
            </p>
          ) : null}
          {invoice.internalNotes ? (
            <div className="border-t border-border pt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Private note (never printed)
              </p>
              <p className="mt-1 whitespace-pre-wrap">{invoice.internalNotes}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </main>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-0.5">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="text-sm text-foreground">{children}</div>
    </div>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
