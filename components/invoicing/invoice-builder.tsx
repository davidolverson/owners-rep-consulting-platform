"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { buildInvoiceFromUnbilled } from "@/lib/actions/invoices";
import { formatIsoUs } from "@/lib/invoicing/dates";
import {
  buildInvoiceLines,
  type ExpenseSource,
  type ManualLineInput,
  type TimeEntrySource,
} from "@/lib/invoicing/math";
import { formatBps, formatCents, formatHours } from "@/lib/invoicing/money";

import {
  blockNativeSubmit,
  checkboxCls,
  FormError,
  FormNote,
  inputCls,
} from "./form-utils";

export type BuilderTimeEntry = TimeEntrySource & { onThisInvoice: boolean };
export type BuilderExpense = ExpenseSource & { onThisInvoice: boolean };

/**
 * Pick the work, watch the totals move, then commit.
 *
 * The preview is computed with the SAME pure function the server uses to
 * materialize the rows (buildInvoiceLines), so the figure on screen and the
 * figure written to the database cannot disagree. That is the entire reason the
 * math module has no database access: it runs in both places unchanged.
 *
 * Re-runnable while the invoice is a draft. Unticking something releases it
 * back to unbilled in the same transaction that rebuilds the lines.
 */
export function InvoiceBuilder({
  invoiceId,
  clientId,
  markupBps,
  timeEntries,
  expenses,
  manualLines,
}: {
  invoiceId: string;
  clientId: string;
  markupBps: number;
  timeEntries: BuilderTimeEntry[];
  expenses: BuilderExpense[];
  /**
   * The draft's existing discount / adjustment rows. REQUIRED, not optional:
   * buildInvoiceFromUnbilled re-reads them and carries them through, so a
   * preview that leaves them out shows a different total from the one that gets
   * persisted a second later. Making it required means the compiler, not a
   * reviewer, catches the next caller that forgets.
   */
  manualLines: ManualLineInput[];
}) {
  const router = useRouter();

  const [selectedEntries, setSelectedEntries] = useState<Set<string>>(
    () => new Set(timeEntries.filter((t) => t.onThisInvoice).map((t) => t.id)),
  );
  const [selectedExpenses, setSelectedExpenses] = useState<Set<string>>(
    () => new Set(expenses.filter((e) => e.onThisInvoice).map((e) => e.id)),
  );
  const [engagementFilter, setEngagementFilter] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const engagementChoices = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of timeEntries) map.set(t.engagementId, t.engagementTitle);
    for (const e of expenses) map.set(e.engagementId, e.engagementTitle);
    return [...map.entries()].sort((a, b) => (a[1] < b[1] ? -1 : 1));
  }, [timeEntries, expenses]);

  function inWindow(date: string): boolean {
    if (from && date < from) return false;
    if (to && date > to) return false;
    return true;
  }
  function inEngagement(engagementId: string): boolean {
    return engagementFilter === "all" || engagementFilter === engagementId;
  }

  const visibleEntries = timeEntries.filter(
    (t) => inWindow(t.workDate) && inEngagement(t.engagementId),
  );
  const visibleExpenses = expenses.filter(
    (e) => inWindow(e.expenseDate) && inEngagement(e.engagementId),
  );

  // The live preview. Identical inputs, identical function, identical integers.
  // `manualLines` is part of "identical inputs": the action passes the draft's
  // existing discount and adjustment rows, so leaving them out here previewed
  // $1,650.00 on a draft the server then persisted at $1,150.00.
  const preview = useMemo(() => {
    try {
      return buildInvoiceLines({
        expenses: expenses.filter((e) => selectedExpenses.has(e.id)),
        timeEntries: timeEntries.filter((t) => selectedEntries.has(t.id)),
        markupBps,
        manualLines,
      });
    } catch {
      return null;
    }
  }, [
    expenses,
    timeEntries,
    selectedExpenses,
    selectedEntries,
    markupBps,
    manualLines,
  ]);

  const totals = preview?.totals ?? null;
  const selectedCount = selectedEntries.size + selectedExpenses.size;

  function toggleEntry(id: string) {
    setSelectedEntries((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleExpense(id: string) {
    setSelectedExpenses((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function selectAllVisible() {
    setSelectedEntries((current) => {
      const next = new Set(current);
      for (const t of visibleEntries) next.add(t.id);
      return next;
    });
    setSelectedExpenses((current) => {
      const next = new Set(current);
      for (const e of visibleExpenses) next.add(e.id);
      return next;
    });
  }
  function clearAll() {
    setSelectedEntries(new Set());
    setSelectedExpenses(new Set());
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const result = await buildInvoiceFromUnbilled({
      invoiceId,
      clientId,
      timeEntryIds: [...selectedEntries],
      expenseIds: [...selectedExpenses],
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  if (timeEntries.length === 0 && expenses.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
        <p className="font-medium">Nothing to bill yet.</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Log some time or an expense against one of this client&apos;s
          engagements and it will show up here.
        </p>
      </div>
    );
  }

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={onSubmit}
      className="space-y-5"
      noValidate
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label
            htmlFor="builderEngagement"
            className="block text-xs font-medium uppercase tracking-wide text-muted-foreground"
          >
            Engagement
          </label>
          <select
            id="builderEngagement"
            value={engagementFilter}
            onChange={(e) => setEngagementFilter(e.target.value)}
            className={`${inputCls} sm:w-64`}
          >
            <option value="all">All engagements</option>
            {engagementChoices.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label
            htmlFor="builderFrom"
            className="block text-xs font-medium uppercase tracking-wide text-muted-foreground"
          >
            From
          </label>
          <input
            id="builderFrom"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={`${inputCls} h-11 sm:w-44`}
          />
        </div>
        <div className="space-y-1">
          <label
            htmlFor="builderTo"
            className="block text-xs font-medium uppercase tracking-wide text-muted-foreground"
          >
            To
          </label>
          <input
            id="builderTo"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={`${inputCls} h-11 sm:w-44`}
          />
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={selectAllVisible}>
            Tick all shown
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={clearAll}>
            Clear
          </Button>
        </div>
      </div>

      {visibleExpenses.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold tracking-tight">
            Reimbursable expenses
          </h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {visibleExpenses.map((expense) => (
              <li key={expense.id}>
                <label className="flex cursor-pointer items-start gap-3 p-3 hover:bg-foreground/[0.03]">
                  <span className="flex h-11 w-6 flex-none items-center justify-center">
                    <input
                      type="checkbox"
                      checked={selectedExpenses.has(expense.id)}
                      onChange={() => toggleExpense(expense.id)}
                      className={checkboxCls}
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-medium">
                        {formatIsoUs(expense.expenseDate)} ·{" "}
                        {expense.engagementTitle}
                      </span>
                      <span className="text-sm tabular-nums">
                        {formatCents(expense.amountCents)}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-sm text-muted-foreground">
                      {expense.description}
                      {expense.vendor ? ` (${expense.vendor})` : ""}
                    </span>
                    {!expense.markupApplies && markupBps > 0 ? (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        No markup on this one.
                      </span>
                    ) : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {visibleEntries.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold tracking-tight">Logged time</h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {visibleEntries.map((entry) => {
              const rate = entry.rateCentsOverride ?? entry.engagementHourlyRateCents;
              return (
                <li key={entry.id}>
                  <label className="flex cursor-pointer items-start gap-3 p-3 hover:bg-foreground/[0.03]">
                    <span className="flex h-11 w-6 flex-none items-center justify-center">
                      <input
                        type="checkbox"
                        checked={selectedEntries.has(entry.id)}
                        onChange={() => toggleEntry(entry.id)}
                        className={checkboxCls}
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-sm font-medium">
                          {formatIsoUs(entry.workDate)} · {entry.engagementTitle}
                        </span>
                        <span className="text-sm tabular-nums">
                          {formatHours(entry.hoursHundredths)} h ×{" "}
                          {formatCents(rate)}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">
                        {entry.description}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {visibleEntries.length === 0 && visibleExpenses.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Nothing matches that filter. Anything you have already ticked is still
          selected.
        </p>
      ) : null}

      <div className="rounded-lg border border-border bg-card p-4">
        <h2 className="text-sm font-semibold tracking-tight">Running total</h2>
        {totals ? (
          <dl className="mt-3 space-y-1.5 text-sm" aria-live="polite">
            <TotalRow
              label="Reimbursable expenses"
              value={formatCents(totals.expenseSubtotalCents)}
            />
            {totals.markupCents !== 0 ? (
              <TotalRow
                label={`Markup ${formatBps(totals.markupBps)} on ${formatCents(totals.markupBaseCents)}`}
                value={formatCents(totals.markupCents)}
              />
            ) : null}
            <TotalRow
              label={`Consulting (${formatHours(totals.laborHoursHundredths)} h)`}
              value={formatCents(totals.laborSubtotalCents)}
            />
            {totals.discountCents !== 0 ? (
              <TotalRow
                label="Discounts"
                value={formatCents(totals.discountCents)}
              />
            ) : null}
            {totals.adjustmentCents !== 0 ? (
              <TotalRow
                label="Adjustments"
                value={formatCents(totals.adjustmentCents)}
              />
            ) : null}
            <div className="flex items-baseline justify-between border-t border-border pt-2 text-base font-semibold">
              <dt>Invoice total</dt>
              <dd className="tabular-nums">{formatCents(totals.totalCents)}</dd>
            </div>
          </dl>
        ) : (
          <p className="mt-2 text-sm text-brand-red">
            Those figures don&apos;t add up. Untick the last item and try again.
          </p>
        )}
      </div>

      <FormError message={error} />
      {/*
        Intentionally unassociated. This describes the whole form, not one
        control, so there is no field for `aria-describedby` to point at and
        attaching it to the nearest input would be a guess that reads wrong.
        It sits in document order where a screen reader reaches it anyway.
      */}
      <FormNote>
        Ticking here does not send anything. It fills in the invoice; you issue
        it separately.
      </FormNote>

      <Button
        type="submit"
        variant="primary"
        disabled={busy || !totals || selectedCount === 0}
      >
        {busy
          ? "Saving…"
          : `Put ${selectedCount} ${selectedCount === 1 ? "item" : "items"} on this invoice`}
      </Button>
      {/* Intentionally unassociated: form-level, and conditional on the
          selection rather than on any one field. Same reasoning as above. */}
      {selectedCount === 0 ? (
        <FormNote>
          Nothing ticked. To start an invoice over, delete the draft - that
          releases every hour and receipt back to unbilled.
        </FormNote>
      ) : null}
    </form>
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
