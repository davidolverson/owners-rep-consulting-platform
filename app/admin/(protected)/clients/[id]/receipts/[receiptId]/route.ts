import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth/session";
import { contentDisposition } from "@/lib/content-disposition";
import { getEngagement } from "@/lib/queries/engagements";
import { getExpense, getReceiptBytes } from "@/lib/queries/expenses";

/**
 * Serves one expense receipt out of Postgres.
 *
 * A route handler rather than a Server Action because it returns BYTES, which a
 * Server Action cannot do. Same shape as the lead-attachment route: hard-verify
 * the session (the /admin proxy gate is optimistic - it only checks that a
 * cookie exists), then prove the receipt actually belongs to the client in the
 * path, so a receipt id from one client can never be pulled through another
 * client's URL.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; receiptId: string }> },
) {
  const session = await getSession();
  if (!session) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const { id, receiptId } = await params;
  const receipt = await getReceiptBytes(receiptId);
  if (!receipt) return new NextResponse("Not found", { status: 404 });

  const expense = await getExpense(receipt.expenseId);
  if (!expense) return new NextResponse("Not found", { status: 404 });

  const engagement = await getEngagement(expense.engagementId);
  if (!engagement || engagement.engagement.clientId !== id) {
    return new NextResponse("Not found", { status: 404 });
  }

  const bytes = Buffer.from(receipt.dataBase64, "base64");

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": receipt.contentType,
      "Content-Length": String(bytes.byteLength),
      // G-001: see lib/content-disposition.ts.
      "Content-Disposition": contentDisposition("inline", receipt.filename),
      // Private client data - never cache in a shared proxy.
      "Cache-Control": "private, no-store",
    },
  });
}
