import { NextResponse } from "next/server";

import { getSession } from "@/lib/auth/session";
import { getLeadAttachment } from "@/lib/queries/leads";
import { contentDisposition } from "@/lib/content-disposition";

/**
 * Serves a lead's uploaded site photo from Postgres.
 *
 * Admin-only: the /admin/* proxy already gates on the session cookie, but we
 * re-check the verified session here so a forged cookie can't pull private
 * customer photos. The attachment must also belong to the lead in the path.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; attachmentId: string }> },
) {
  const session = await getSession();
  if (!session) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const { id, attachmentId } = await params;
  const attachment = await getLeadAttachment(attachmentId);

  if (!attachment || attachment.leadId !== id) {
    return new NextResponse("Not found", { status: 404 });
  }

  const bytes = Buffer.from(attachment.dataBase64, "base64");

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": attachment.contentType,
      "Content-Length": String(bytes.byteLength),
      // G-001: a non-Latin-1 filename used to THROW while building this
      // Response, 500ing a file that uploaded fine. RFC 6266 both halves.
      "Content-Disposition": contentDisposition("inline", attachment.filename),
      // Private customer data — never cache in shared proxies.
      "Cache-Control": "private, no-store",
    },
  });
}
