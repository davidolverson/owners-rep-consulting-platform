import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth/session";
import { toCsv } from "@/lib/invoicing/csv";
import { formatCentsBare, formatHours } from "@/lib/invoicing/money";
import { getInvoiceForAdmin } from "@/lib/queries/invoices";
import { contentDisposition } from "@/lib/content-disposition";

/**
 * Line items as CSV, for a spreadsheet or an accountant.
 *
 * A route handler rather than a Server Action because it returns a FILE, which
 * a Server Action cannot. Amounts use formatCentsBare ("1234.50"), never
 * formatCents, so a spreadsheet reads them as numbers instead of as text with a
 * currency symbol and thousands separators buried in it.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session) return new NextResponse("Unauthorized", { status: 401 });

  const { id } = await params;
  const found = await getInvoiceForAdmin(id);
  if (!found) return new NextResponse("Not found", { status: 404 });

  const { invoice, client, lines } = found;

  const header = [
    "invoice_number",
    "client",
    "line_no",
    "date",
    "product_or_service",
    "description",
    "kind",
    "quantity",
    "unit",
    "rate",
    "amount",
  ];

  const rows = lines.map((line, index) => [
    invoice.number ?? "DRAFT",
    client.displayName,
    String(index + 1),
    line.lineDate ?? "",
    line.groupLabel,
    line.description,
    line.kind,
    formatHours(line.quantityHundredths),
    line.unitLabel,
    formatCentsBare(line.unitRateCents),
    formatCentsBare(line.amountCents),
  ]);

  // A trailing total row, so the file is checkable on its own.
  rows.push([
    invoice.number ?? "DRAFT",
    client.displayName,
    "",
    "",
    "TOTAL",
    "",
    "",
    formatHours(invoice.laborHoursHundredths),
    "hr",
    "",
    formatCentsBare(invoice.totalCents),
  ]);

  const csv = toCsv([header, ...rows]);
  const filename = `${(invoice.number ?? "draft-invoice").replace(/[^\w-]/g, "")}-lines.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      // G-001: this one builds its own filename, but routing it through the
      // same helper keeps the three byte-serving routes from drifting again.
      "Content-Disposition": contentDisposition("attachment", filename),
      "Cache-Control": "private, no-store",
    },
  });
}
