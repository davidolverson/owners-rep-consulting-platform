import Link from "next/link";
import { notFound } from "next/navigation";

import type { InvoiceDocumentData } from "@/components/invoicing/document-model";
import InvoiceDocument from "@/components/invoicing/invoice-document";
import { PrintButton } from "@/components/invoicing/print-button";
import { dueDateFor, formatIsoLong, todayIso } from "@/lib/invoicing/dates";
import { isOverdue } from "@/lib/invoicing/status";
import { getInvoiceForAdmin } from "@/lib/queries/invoices";

/** Reads the database; see the note on the public page. Never prerender this. */
export const dynamic = "force-dynamic";

export const metadata = { title: "Invoice preview" };

type Params = Promise<{ id: string }>;

export default async function AdminInvoicePrintPage({
  params,
}: {
  params: Params;
}) {
  const { id } = await params;
  const record = await getInvoiceForAdmin(id);
  if (!record) notFound();

  const { invoice, client, lines, payments } = record;
  const today = todayIso();

  // A DRAFT has no number, no issue date, no due date and no bill-to snapshot
  // yet - those are burned at issue. The preview fills them from the live
  // client record and today's date so Alex can see the real shape of the
  // document before he commits to it. NOTHING here is written back: these are
  // display fallbacks, and the banner says so.
  const issueDate = invoice.issueDate ?? today;
  const dueDate =
    invoice.dueDate ?? dueDateFor(issueDate, invoice.termsNetDays);

  const data: InvoiceDocumentData = {
    number: invoice.number,
    status: invoice.status,
    title: invoice.title,
    issueDate,
    dueDate,
    termsNetDays: invoice.termsNetDays,
    currency: invoice.currency,
    notes: invoice.notes,
    voidReason: invoice.voidReason,
    paymentInstructions: invoice.paymentInstructions,
    payToName: invoice.payToName,
    payUrl: invoice.payUrl,
    billToContactName: invoice.billToContactName ?? client.contactName,
    billToCompany: invoice.billToCompany ?? client.companyName,
    billToStreetLine1: invoice.billToStreetLine1 ?? client.streetLine1,
    billToStreetLine2: invoice.billToStreetLine2 ?? client.streetLine2,
    billToCity: invoice.billToCity ?? client.city,
    billToState: invoice.billToState ?? client.state,
    billToPostalCode: invoice.billToPostalCode ?? client.postalCode,
    billToCountry: invoice.billToCountry ?? client.country,
    billToEmail: invoice.billToEmail ?? client.email,
    fromName: invoice.fromName,
    fromStreet: invoice.fromStreet,
    fromCityLine: invoice.fromCityLine,
    fromEmail: invoice.fromEmail,
    fromPhone: invoice.fromPhone,
    laborSubtotalCents: invoice.laborSubtotalCents,
    expenseSubtotalCents: invoice.expenseSubtotalCents,
    markupBaseCents: invoice.markupBaseCents,
    markupBps: invoice.markupBps,
    markupCents: invoice.markupCents,
    discountCents: invoice.discountCents,
    adjustmentCents: invoice.adjustmentCents,
    subtotalCents: invoice.subtotalCents,
    totalCents: invoice.totalCents,
    amountPaidCents: invoice.amountPaidCents,
    balanceDueCents: invoice.totalCents - invoice.amountPaidCents,
    laborHoursHundredths: invoice.laborHoursHundredths,
    overdue: isOverdue({ status: invoice.status, dueDate }, today),
    lines,
    payments,
  };

  // A void invoice is still printable - that is how the record gets filed - but
  // the paper has to say so on its face, or a saved PDF of a cancelled invoice
  // is indistinguishable from a live one.
  const previewNote =
    invoice.status === "draft"
      ? "PREVIEW / NOT ISSUED. The number, invoice date and due date shown are placeholders until this invoice is issued."
      : invoice.status === "void"
        ? `VOID / NOT PAYABLE. This invoice was cancelled${
            invoice.voidedAt
              ? ` on ${formatIsoLong(todayIso(invoice.voidedAt))}`
              : ""
          }. Nothing is owed on it.${
            invoice.voidReason ? ` Reason: ${invoice.voidReason}` : ""
          }`
        : undefined;

  return (
    <div className="min-h-screen bg-background py-6 print:py-0 sm:py-10">
      <div className="no-print mx-auto mb-6 flex w-full max-w-[900px] flex-wrap items-center justify-between gap-4 px-5 sm:px-8">
        <Link
          href={`/admin/invoices/${id}`}
          className="mono-label-xs text-brand-blue hover:underline"
        >
          BACK TO INVOICE
        </Link>
        <PrintButton />
      </div>

      <InvoiceDocument invoice={data} previewNote={previewNote} />

      <p className="no-print mx-auto mt-6 w-full max-w-[900px] px-5 text-xs text-muted-foreground sm:px-8">
        This is the same document the client sees at their private link, minus
        this bar. Printing from here produces an identical PDF.
      </p>
    </div>
  );
}
