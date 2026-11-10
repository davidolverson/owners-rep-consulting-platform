import { LogoMark } from "@/components/brand/logo";
import {
  buildInvoiceDocumentModel,
  type InvoiceDocumentData,
} from "@/components/invoicing/document-model";
import { formatBps, formatCents, formatHours } from "@/lib/invoicing/money";

export type { InvoiceDocumentData } from "@/components/invoicing/document-model";

type InvoiceDocumentProps = {
  invoice: InvoiceDocumentData;
  /**
   * Corner note for the owner's own preview ("PREVIEW - NOT SENT"). Never set
   * on the client-facing page: a client should see a document, not our chrome.
   */
  previewNote?: string;
};

const COLUMN_COUNT = 7;

/**
 * The printable invoice document.
 *
 * Screen styling follows DESIGN.md (sharp corners, hairline rules, mono caps,
 * no shadows, no card chrome). Print styling lives in the `@media print` block
 * at the end of app/globals.css and turns the same markup into ink on paper:
 * light tokens regardless of theme, repeated table headers, rows that do not
 * split across a page break, and a running per-page footer carrying the invoice
 * number. Ctrl+P / Save as PDF is the whole PDF pipeline - no PDF library is
 * permitted on this project, and none is needed.
 *
 * CONTRACT: default export, one prop, a FULLY-RESOLVED invoice. This component
 * does no fetching, no money arithmetic and no fallback invention. Every cent it
 * prints is an integer that was rounded once, persisted, and frozen at issue.
 */
export default function InvoiceDocument({
  invoice,
  previewNote,
}: InvoiceDocumentProps) {
  const model = buildInvoiceDocumentModel(invoice);
  const showMarkupNote = invoice.markupCents !== 0 || invoice.markupBaseCents !== 0;
  const showHours = model.hours.rows.length > 0;

  return (
    <article className="invoice-sheet mx-auto w-full max-w-[900px] bg-surface text-foreground">
      {/* ---- Header: firm block left, mark right ---------------------------- */}
      <header className="flex flex-wrap items-start justify-between gap-6 border-b border-border-strong px-5 pb-6 pt-6 sm:px-8">
        <div className="min-w-0">
          <h1 className="font-display text-[clamp(28px,7vw,44px)] leading-none">
            INVOICE
          </h1>
          <p className="mt-3 text-sm font-medium">{invoice.fromName}</p>
          <address className="mt-1 space-y-0.5 text-sm not-italic text-muted-foreground">
            {model.fromLines.map((line, i) => (
              <span key={`from-${i}`} className="block">
                {line}
              </span>
            ))}
          </address>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          <LogoMark className="h-14 w-14 sm:h-16 sm:w-16" />
          <span className="mono-label-xs text-right leading-tight text-muted-foreground">
            SOLUTIONS
            <br />
            CONSTRUCTION
          </span>
        </div>
      </header>

      {previewNote ? (
        <p className="mono-label-xs border-b border-border-strong bg-brand-red/10 px-5 py-2 text-brand-red sm:px-8">
          {previewNote}
        </p>
      ) : null}

      {/* ---- Project title, Bill to, Invoice details ------------------------ */}
      <section className="grid gap-8 border-b border-border-strong px-5 py-7 sm:px-8 md:grid-cols-[1fr_auto] md:gap-12">
        <div className="min-w-0">
          <h2 className="text-lg font-medium break-words sm:text-xl">
            {invoice.title}
          </h2>

          <h3 className="mono-label-xs mt-6 text-muted-foreground">BILL TO</h3>
          {model.billToLines.length > 0 ? (
            <address className="mt-2 space-y-0.5 text-sm not-italic">
              {model.billToLines.map((line, i) => (
                <span key={`billto-${i}`} className="block">
                  {line}
                </span>
              ))}
            </address>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">
              No billing address on file.
            </p>
          )}
        </div>

        <div className="min-w-0">
          <h3 className="mono-label-xs text-muted-foreground">INVOICE DETAILS</h3>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Invoice no.</dt>
            <dd className="font-medium tabular-nums">{model.numberLabel}</dd>

            <dt className="text-muted-foreground">Terms</dt>
            <dd className="tabular-nums">{model.termsLabel}</dd>

            <dt className="text-muted-foreground">Invoice date</dt>
            <dd className="tabular-nums">{model.issueDateLabel || "-"}</dd>

            <dt className="text-muted-foreground">Due date</dt>
            <dd className="tabular-nums">{model.dueDateLabel || "-"}</dd>

            {invoice.currency !== "USD" ? (
              <>
                <dt className="text-muted-foreground">Currency</dt>
                <dd className="tabular-nums">{invoice.currency}</dd>
              </>
            ) : null}
          </dl>

          {/* VOID outranks everything: a cancelled invoice must never present
              as payable, and isOverdue() returns false for void so neither of
              the other two branches would ever fire. */}
          {model.voidNotice ? (
            <p className="mono-label-xs mt-4 inline-block border-2 border-brand-red px-2 py-1 text-brand-red">
              {model.voidNotice}
            </p>
          ) : invoice.status === "paid" ? (
            <p className="mono-label-xs mt-4 inline-block border border-brand-blue px-2 py-1 text-brand-blue">
              PAID IN FULL
            </p>
          ) : invoice.overdue ? (
            <p className="mono-label-xs mt-4 inline-block border border-brand-red px-2 py-1 text-brand-red">
              PAST DUE
            </p>
          ) : null}
        </div>
      </section>

      {/* ---- Line items ------------------------------------------------------ */}
      <section className="px-5 py-7 sm:px-8">
        <div className="inv-table-wrap">
          <table className="inv-table w-full border-collapse text-left text-sm">
            <caption className="mono-label-xs pb-3 text-left text-muted-foreground">
              LINE ITEMS / {model.lineCount}{" "}
              {model.lineCount === 1 ? "ENTRY" : "ENTRIES"} ON INVOICE{" "}
              {model.numberLabel}
            </caption>
            <thead>
              <tr className="border-y border-border-strong">
                <th scope="col" className="inv-num py-2 pr-2 font-medium">
                  #
                </th>
                <th scope="col" className="inv-col-date py-2 pr-3 font-medium">
                  Date
                </th>
                <th scope="col" className="inv-col-service py-2 pr-3 font-medium">
                  Product or service
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Description
                </th>
                <th scope="col" className="inv-col-qty py-2 pr-3 text-right font-medium">
                  Qty
                </th>
                <th scope="col" className="inv-col-rate py-2 pr-3 text-right font-medium">
                  Rate
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Amount
                </th>
              </tr>
            </thead>

            {model.groups.map((group) => (
              <tbody key={group.key} className="inv-group">
                {group.rows.map((row) => (
                  <tr key={row.index} className="inv-line border-b border-border">
                    <th
                      scope="row"
                      className="inv-num py-3 pr-2 align-top font-normal tabular-nums text-muted-foreground"
                    >
                      {row.index}.
                    </th>
                    <td className="inv-col-date py-3 pr-3 align-top tabular-nums whitespace-nowrap">
                      {row.dateLabel}
                    </td>
                    <td className="inv-col-service py-3 pr-3 align-top font-medium">
                      {group.label}
                    </td>
                    <td className="py-3 pr-3 align-top">
                      <span className="inv-desc block whitespace-pre-line">
                        {row.line.description}
                      </span>
                      {/* Below 640px the Date / Service / Qty / Rate columns are
                          collapsed, so their content moves here. Hidden in print. */}
                      <span className="inv-meta-mobile mono-label-xs mt-1 block text-muted-foreground">
                        {[
                          row.dateLabel,
                          group.label,
                          `${row.qtyLabel} ${row.line.unitLabel === "hr" ? "HR" : "×"} ${row.rateLabel}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </td>
                    <td className="inv-col-qty py-3 pr-3 text-right align-top tabular-nums">
                      {row.qtyLabel}
                    </td>
                    <td className="inv-col-rate py-3 pr-3 text-right align-top tabular-nums whitespace-nowrap">
                      {row.rateLabel}
                    </td>
                    <td className="py-3 text-right align-top tabular-nums whitespace-nowrap">
                      {row.amountLabel}
                    </td>
                  </tr>
                ))}

                {group.showSubtotal ? (
                  <tr className="inv-line inv-subtotal border-b border-border-strong">
                    <th
                      scope="row"
                      colSpan={COLUMN_COUNT - 1}
                      className="py-3 pr-3 text-right font-medium"
                    >
                      Subtotal / {group.label}
                    </th>
                    <td className="py-3 text-right font-medium tabular-nums whitespace-nowrap">
                      {group.subtotalLabel}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            ))}

            {/* Print-only running footer. `display: table-footer-group` repeats
                it at the foot of every printed page AND reserves the space, so
                unlike a position:fixed footer it can never overlap a row. */}
            <tfoot className="inv-running-foot" aria-hidden>
              <tr>
                <td colSpan={COLUMN_COUNT} className="pt-2 text-xs">
                  {model.numberLabel} · {invoice.fromName} ·{" "}
                  {model.lineCount} line {model.lineCount === 1 ? "item" : "items"}{" "}
                  · Total {formatCents(invoice.totalCents)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {model.groups.length === 0 ? (
          <p className="border-y border-border py-6 text-sm text-muted-foreground">
            No line items on this invoice.
          </p>
        ) : null}

        {/* ---- Totals ladder ------------------------------------------------- */}
        <div className="inv-avoid-break mt-8 flex justify-end">
          <dl className="w-full max-w-sm text-sm">
            {model.totals.map((row) => (
              <div
                key={row.key}
                className={
                  row.emphasis === "grand"
                    ? "flex items-baseline justify-between gap-6 border-t border-border-strong py-3"
                    : "flex items-baseline justify-between gap-6 border-t border-border py-2"
                }
              >
                <dt
                  className={
                    row.emphasis === "normal"
                      ? "text-muted-foreground"
                      : "font-medium"
                  }
                >
                  {row.label}
                </dt>
                <dd
                  className={
                    row.emphasis === "grand"
                      ? "font-display text-xl tabular-nums"
                      : row.emphasis === "strong"
                        ? "font-medium tabular-nums"
                        : "tabular-nums"
                  }
                >
                  {row.valueLabel}
                </dd>
              </div>
            ))}
            {/* balanceDueLabel is already $0.00 on a void invoice (see
                effectiveBalanceCents); the marker says WHY, so the ladder
                cannot read as an ordinary settled bill. */}
            <div className="flex items-baseline justify-between gap-6 border-t-2 border-border-strong py-3">
              <dt className="mono-label-xs">
                {model.isVoid ? "AMOUNT DUE / VOID" : "AMOUNT DUE"}
              </dt>
              <dd className="font-display text-2xl tabular-nums">
                {model.balanceDueLabel}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* ---- Markup transparency + hours summary ---------------------------- */}
      {showMarkupNote || showHours ? (
        <section className="grid gap-8 border-t border-border-strong px-5 py-7 sm:px-8 md:grid-cols-2">
          {showHours ? (
            <div className="inv-avoid-break min-w-0">
              <h3 className="mono-label-xs text-muted-foreground">
                HOURS SUMMARY
              </h3>
              <table className="mt-2 w-full border-collapse text-left text-sm">
                <caption className="sr-only">
                  Hours billed on this invoice, by engagement
                </caption>
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className="py-1.5 pr-3 font-medium">
                      Engagement
                    </th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                      Hours
                    </th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                      Rate
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {model.hours.rows.map((row, i) => (
                    <tr key={`hours-${i}`} className="inv-line border-b border-border">
                      <th scope="row" className="py-2 pr-3 font-normal">
                        {row.label}
                      </th>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {row.hoursLabel}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">
                        {row.rateCents === null ? "Mixed" : formatCents(row.rateCents)}
                      </td>
                      <td className="py-2 text-right tabular-nums whitespace-nowrap">
                        {formatCents(row.amountCents)}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className="py-2 pr-3 font-medium">
                      Total
                    </th>
                    <td className="py-2 pr-3 text-right font-medium tabular-nums">
                      {model.hours.totalHoursLabel}
                    </td>
                    <td className="py-2 pr-3" />
                    <td className="py-2 text-right font-medium tabular-nums whitespace-nowrap">
                      {formatCents(model.hours.totalAmountCents)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : null}

          {showMarkupNote ? (
            <div className="inv-avoid-break min-w-0">
              <h3 className="mono-label-xs text-muted-foreground">
                HOW THE MARKUP WAS CALCULATED
              </h3>
              <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
                <dt className="text-muted-foreground">
                  Reimbursable expenses billed
                </dt>
                <dd className="tabular-nums">
                  {formatCents(invoice.expenseSubtotalCents)}
                </dd>
                <dt className="text-muted-foreground">Markup applies to</dt>
                <dd className="tabular-nums">
                  {formatCents(invoice.markupBaseCents)}
                </dd>
                <dt className="text-muted-foreground">Markup rate</dt>
                <dd className="tabular-nums">{formatBps(invoice.markupBps)}</dd>
                <dt className="font-medium">Markup charged</dt>
                <dd className="font-medium tabular-nums">
                  {formatCents(invoice.markupCents)}
                </dd>
              </dl>
              <p className="mt-3 text-sm text-muted-foreground">
                The markup is worked out once, on the total of the expenses it
                applies to, and rounded once to the nearest cent. Expenses passed
                through at cost are excluded from that base.
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* ---- Payments received ---------------------------------------------- */}
      {model.payments.length > 0 ? (
        <section className="inv-avoid-break border-t border-border-strong px-5 py-7 sm:px-8">
          <h3 className="mono-label-xs text-muted-foreground">
            PAYMENTS RECEIVED
          </h3>
          <table className="mt-2 w-full max-w-xl border-collapse text-left text-sm">
            <caption className="sr-only">Payments recorded against this invoice</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Date
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Method
                </th>
                <th scope="col" className="py-1.5 pr-3 font-medium">
                  Reference
                </th>
                <th scope="col" className="py-1.5 text-right font-medium">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {model.payments.map((payment, i) => (
                <tr
                  key={`${payment.dateLabel}-${payment.amountLabel}-${i}`}
                  className="inv-line border-b border-border"
                >
                  <td className="py-2 pr-3 tabular-nums whitespace-nowrap">
                    {payment.dateLabel}
                  </td>
                  <td className="py-2 pr-3">{payment.methodLabel}</td>
                  <td className="py-2 pr-3 break-words">
                    {payment.reference ?? "-"}
                  </td>
                  <td className="py-2 text-right tabular-nums whitespace-nowrap">
                    {payment.amountLabel}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {/* ---- Notes ----------------------------------------------------------- */}
      {invoice.notes?.trim() ? (
        <section className="inv-avoid-break border-t border-border-strong px-5 py-7 sm:px-8">
          <h3 className="mono-label-xs text-muted-foreground">NOTES</h3>
          <p className="mt-2 max-w-prose text-sm whitespace-pre-line">
            {invoice.notes.trim()}
          </p>
        </section>
      ) : null}

      {/* ---- Ways to pay ----------------------------------------------------- */}
      <section className="inv-avoid-break border-t border-border-strong px-5 py-7 sm:px-8">
        <h3 className="mono-label-xs text-muted-foreground">WAYS TO PAY</h3>
        {model.isVoid ? (
          <p className="mt-2 max-w-prose text-sm font-medium text-brand-red">
            This invoice has been voided. Nothing is owed on it, and it should
            not be paid.
          </p>
        ) : null}
        <div className="mt-2 max-w-prose space-y-2 text-sm">
          {model.paymentParagraphs.map((paragraph, i) => (
            <p key={`pay-${i}`} className="whitespace-pre-line">
              {paragraph}
            </p>
          ))}
        </div>

        {/* Never offer a payment link on a cancelled document. */}
        {model.payUrl && !model.isVoid ? (
          <p className="mt-5">
            <a
              href={model.payUrl}
              rel="noopener noreferrer nofollow"
              className="mono-label inline-flex min-h-11 items-center border border-border-strong bg-surface-inverted px-5 text-foreground-inverted transition-colors hover:bg-brand-red hover:border-brand-red"
            >
              VIEW AND PAY →
            </a>
          </p>
        ) : null}

        <p className="mt-5 text-sm text-muted-foreground">
          Questions on any line? Reply to the email this arrived on, or call{" "}
          {invoice.fromPhone ?? "the office"}. Reference invoice{" "}
          {model.numberLabel}.
        </p>
      </section>

      {/* Final in-flow footer. The per-page repeat lives in the table's tfoot. */}
      <footer className="border-t border-border-strong px-5 py-5 text-xs text-muted-foreground sm:px-8">
        Invoice {model.numberLabel} · {invoice.fromName}
        {invoice.fromCityLine ? ` · ${invoice.fromCityLine}` : ""} ·{" "}
        {model.lineCount} line {model.lineCount === 1 ? "item" : "items"} ·{" "}
        {formatHours(invoice.laborHoursHundredths)} hours billed · Total{" "}
        {formatCents(invoice.totalCents)}
      </footer>
    </article>
  );
}
