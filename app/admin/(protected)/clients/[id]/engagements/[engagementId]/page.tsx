import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Paperclip } from "lucide-react";

import { ExpenseForm } from "@/components/invoicing/expense-form";
import { JurisdictionReviewForm } from "@/components/invoicing/jurisdiction-review-form";
import { LedgerRowActions } from "@/components/invoicing/ledger-row-actions";
import { TimeLogGrid } from "@/components/invoicing/time-log-grid";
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
  formatBps,
  formatCents,
  formatHours,
  formatIsoUs,
  multiplyHoursByRate,
  sumCents,
  todayIso,
} from "@/lib/invoicing";
import { readJurisdictionReview } from "@/lib/jurisdiction/require-gate";
import { evaluateGate } from "@/lib/jurisdiction/gate";
import { getEngagementForClient } from "@/lib/queries/engagements";
import { getExpenseReceipts, listExpenses } from "@/lib/queries/expenses";
import { listTimeEntries } from "@/lib/queries/time-entries";
import { engagementStatusLabels } from "@/lib/validators/engagement";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string; engagementId: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  // SEC-003: same ownership predicate as the page body, not a second rule.
  // A title is still a disclosure, and metadata is where a missing check hides.
  const { id, engagementId } = await params;
  const found = await getEngagementForClient(id, engagementId);
  return { title: found ? found.engagement.title : "Engagement" };
}

export default async function EngagementDetailPage({
  params,
}: {
  params: Params;
}) {
  const { id, engagementId } = await params;
  const found = await getEngagementForClient(id, engagementId);
  if (!found) notFound();

  const { engagement, client } = found;
  const [entries, expenses, jurisdictionReview] = await Promise.all([
    listTimeEntries({ engagementId, limit: 300 }),
    listExpenses({ engagementId, limit: 300 }),
    readJurisdictionReview(engagementId),
  ]);
  const gate = evaluateGate(jurisdictionReview);

  // Receipt metadata only, and only where there is one. The bytes never come
  // near an RSC payload; they are served on request by the route handler.
  const receiptsByExpense = new Map<
    string,
    { id: string; filename: string; contentType: string }[]
  >();
  const withReceipts = expenses.filter((e) => Number(e.receiptCount) > 0).slice(0, 60);
  const receiptLists = await Promise.all(
    withReceipts.map((e) => getExpenseReceipts(e.id)),
  );
  withReceipts.forEach((expense, index) => {
    receiptsByExpense.set(expense.id, receiptLists[index] ?? []);
  });

  const unbilledEntries = entries.filter((e) => !e.invoiceId && e.billable);
  const unbilledHours = unbilledEntries.reduce(
    (sum, e) => sum + e.hoursHundredths,
    0,
  );
  const unbilledLaborCents = sumCents(
    unbilledEntries.map((e) =>
      multiplyHoursByRate(
        e.hoursHundredths,
        e.rateCentsOverride ?? e.engagementHourlyRateCents,
      ),
    ),
  );
  const unbilledExpenseCents = sumCents(
    expenses.filter((e) => !e.invoiceId && e.billable).map((e) => e.amountCents),
  );

  const today = todayIso();
  const engagementChoices = [{ id: engagement.id, title: engagement.title }];

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href={`/admin/clients/${id}`}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back to{" "}
            {client.displayName}
          </Link>
        </Button>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {engagement.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {formatCents(engagement.hourlyRateCents)}/hr ·{" "}
            {formatBps(engagement.expenseMarkupBps)} expense markup · Net{" "}
            {engagement.defaultTermsNetDays}
            {engagement.code ? ` · ${engagement.code}` : ""}
          </p>
          <Badge variant="muted">
            {engagementStatusLabels[engagement.status]}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={`/admin/clients/${id}/engagements/${engagementId}/edit`}>
              Edit
            </Link>
          </Button>
          <Button asChild variant="primary" size="sm">
            <Link href={`/admin/invoices/new?client=${id}`}>New invoice</Link>
          </Button>
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Jurisdiction review</CardTitle>
          <CardDescription>
            Required before this engagement can go active or accept time.{" "}
            {gate.permitted
              ? "Current determination permits billable work."
              : `Blocked: ${gate.reason}`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <JurisdictionReviewForm
            engagementId={engagement.id}
            existing={jurisdictionReview}
          />
        </CardContent>
      </Card>

      <section className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Unbilled hours</CardDescription>
            <CardTitle className="text-xl">
              {formatHours(unbilledHours)} h
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Unbilled value</CardDescription>
            <CardTitle className="text-xl">
              {formatCents(unbilledLaborCents)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Unbilled expenses</CardDescription>
            <CardTitle className="text-xl">
              {formatCents(unbilledExpenseCents)}
            </CardTitle>
          </CardHeader>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Log time</CardTitle>
          <CardDescription>
            Several days at once. Everything saves together or not at all.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TimeLogGrid
            engagements={[
              {
                id: engagement.id,
                title: engagement.title,
                hourlyRateCents: engagement.hourlyRateCents,
              },
            ]}
            defaultEngagementId={engagement.id}
            todayIso={today}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Log an expense</CardTitle>
          <CardDescription>
            What you actually spent, with the receipt if you have it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ExpenseForm
            engagements={engagementChoices}
            defaultEngagementId={engagement.id}
            defaultMarkupApplies={engagement.expenseMarkupBps > 0}
            todayIso={today}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Time log</CardTitle>
          <CardDescription>Newest first. {entries.length} entries.</CardDescription>
        </CardHeader>
        <CardContent>
          {entries.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              Nothing logged against this engagement yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {formatIsoUs(entry.workDate)} ·{" "}
                      {formatHours(entry.hoursHundredths)} h ·{" "}
                      {formatCents(
                        multiplyHoursByRate(
                          entry.hoursHundredths,
                          entry.rateCentsOverride ?? entry.engagementHourlyRateCents,
                        ),
                      )}
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {entry.description}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                      {entry.invoiceId ? (
                        <Link
                          href={`/admin/invoices/${entry.invoiceId}`}
                          className="text-brand-blue hover:underline"
                        >
                          On an invoice
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">Unbilled</span>
                      )}
                      {!entry.billable ? (
                        <Badge variant="muted">Not billable</Badge>
                      ) : null}
                    </p>
                  </div>
                  <LedgerRowActions
                    kind="time"
                    id={entry.id}
                    billed={Boolean(entry.invoiceId)}
                  />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Expenses</CardTitle>
          <CardDescription>
            Newest first. {expenses.length} logged.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {expenses.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              No expenses logged against this engagement yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {expenses.map((expense) => {
                const receipts = receiptsByExpense.get(expense.id) ?? [];
                return (
                  <li
                    key={expense.id}
                    className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {formatIsoUs(expense.expenseDate)} ·{" "}
                        {formatCents(expense.amountCents)}
                        {expense.vendor ? ` · ${expense.vendor}` : ""}
                      </p>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {expense.description}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        {expense.invoiceId ? (
                          <Link
                            href={`/admin/invoices/${expense.invoiceId}`}
                            className="text-brand-blue hover:underline"
                          >
                            On an invoice
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">Unbilled</span>
                        )}
                        {!expense.markupApplies ? (
                          <Badge variant="muted">No markup</Badge>
                        ) : null}
                        {!expense.billable ? (
                          <Badge variant="muted">Not billable</Badge>
                        ) : null}
                      </p>
                      {receipts.length > 0 ? (
                        <ul className="mt-2 flex flex-wrap gap-3">
                          {receipts.map((receipt) => (
                            <li key={receipt.id}>
                              <a
                                href={`/admin/clients/${id}/receipts/${receipt.id}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex min-h-11 items-center gap-1.5 text-xs text-brand-blue hover:underline"
                              >
                                <Paperclip className="h-3.5 w-3.5" aria-hidden />
                                {receipt.filename}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                    <LedgerRowActions
                      kind="expense"
                      id={expense.id}
                      billed={Boolean(expense.invoiceId)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
