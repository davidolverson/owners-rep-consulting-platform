/**
 * Invoice delivery over Resend, in the exact env-gated shape of
 * lib/notify-lead.ts: no key means a structured console line and nothing else,
 * a key means one POST, and it NEVER throws - a delivery failure must not undo
 * an invoice that is already issued.
 *
 * TWO SAFETY GATES, both deliberate:
 *
 *  1. NOTHING IS SENT OUTSIDE PRODUCTION. `NOTIFY_EMAIL` on this project is
 *     Alex's real inbox, and the recipient here is a real CLIENT. A test send
 *     from a laptop would put a fake invoice in a real person's mail. Set
 *     INVOICE_EMAIL_DEV_OVERRIDE to a mailbox you own if you genuinely need to
 *     exercise the path locally.
 *  2. The caller (lib/actions/invoices.ts) refuses to reach this at all for a
 *     draft or a void invoice, so there is no path that emails a document
 *     without a number and a live link.
 *
 * HTML is TABLE-BASED with inline styles only. Outlook renders with Word, which
 * has no flexbox and no grid.
 */

import { formatIsoLong } from "@/lib/invoicing/dates";
import { formatCents } from "@/lib/invoicing/money";
import { publicInvoiceUrl } from "@/lib/invoicing/token";
import { headerSafe } from "@/lib/email-safe";

export type InvoiceEmailPayload = {
  number: string;
  title: string;
  issueDate: string | null;
  dueDate: string | null;
  totalCents: number;
  amountPaidCents: number;
  publicToken: string;
  contactName: string | null;
  fromName: string;
  fromEmail: string | null;
  fromPhone: string | null;
  to: string;
};

const DEFAULT_FROM = "Acme Advisory <leads@example.com>";

/** Resolves true only when a message actually left the building. */
export async function sendInvoiceEmail(
  payload: InvoiceEmailPayload,
): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_FROM ?? DEFAULT_FROM;
  const url = publicInvoiceUrl(payload.publicToken);
  const balanceCents = payload.totalCents - payload.amountPaidCents;

  // EMAIL-004. `url` is the unauthenticated bearer link to ONE client's invoice
  // document - the public invoice page sets `no-referrer` precisely because the
  // URL is the credential. Container logs are retained, readable by anyone with
  // Coolify or Docker access, and outlive the invoice, so the credential does
  // not go in them under production. The development affordance below (copy the
  // live link to test the path) is the whole reason it was ever printed, and it
  // is kept for development only.
  const inProduction = process.env.NODE_ENV === "production";
  const logLine = JSON.stringify({
    msg: "[invoice] send requested",
    number: payload.number,
    to: payload.to,
    balance: formatCents(balanceCents),
    link: inProduction ? "<redacted: public invoice token>" : url,
  });

  if (!inProduction && !process.env.INVOICE_EMAIL_DEV_OVERRIDE) {
    console.log(logLine);
    console.warn(
      "[sendInvoiceEmail] not production - nothing was emailed. The link above is live; copy it if you need to test.",
    );
    return false;
  }

  if (!apiKey) {
    console.log(logLine);
    console.warn("[sendInvoiceEmail] RESEND_API_KEY missing - email skipped.");
    return false;
  }

  const to = process.env.INVOICE_EMAIL_DEV_OVERRIDE?.trim() || payload.to;
  // EMAIL-001. `fromName` is a site setting rather than public input, so this
  // is the weakest of the three subject sites - guarded anyway, because the
  // rule is "no control character in a header-shaped field", not "no control
  // character from an anonymous source".
  const subject = `Invoice ${headerSafe(payload.number)} from ${headerSafe(payload.fromName)}`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text: renderText(payload, url, balanceCents),
        html: renderHtml(payload, url, balanceCents),
        ...(payload.fromEmail ? { reply_to: payload.fromEmail } : {}),
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "<unreadable>");
      console.error(`[sendInvoiceEmail] resend ${res.status}: ${body.slice(0, 500)}`);
      return false;
    }
    console.log(`[sendInvoiceEmail] sent ${payload.number} to ${to}`);
    return true;
  } catch (err) {
    console.error("[sendInvoiceEmail] network error", err);
    return false;
  }
}

function renderText(
  payload: InvoiceEmailPayload,
  url: string,
  balanceCents: number,
): string {
  return [
    `Invoice ${headerSafe(payload.number)}`,
    headerSafe(payload.title),
    ``,
    payload.issueDate ? `Invoice date: ${formatIsoLong(payload.issueDate)}` : "",
    payload.dueDate ? `Due: ${formatIsoLong(payload.dueDate)}` : "",
    `Total: ${formatCents(payload.totalCents)}`,
    payload.amountPaidCents !== 0
      ? `Received: ${formatCents(payload.amountPaidCents)}`
      : "",
    `Balance due: ${formatCents(balanceCents)}`,
    ``,
    `View and print your invoice:`,
    url,
    ``,
    payload.fromPhone ? `Questions? Call ${payload.fromPhone}.` : "",
    payload.fromEmail ? `Or reply to this email.` : "",
    ``,
    payload.fromName,
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function renderHtml(
  payload: InvoiceEmailPayload,
  url: string,
  balanceCents: number,
): string {
  const rows: [string, string][] = [
    ["Invoice", esc(payload.number)],
    ["For", esc(payload.title)],
  ];
  if (payload.issueDate) {
    rows.push(["Invoice date", esc(formatIsoLong(payload.issueDate))]);
  }
  if (payload.dueDate) rows.push(["Due", esc(formatIsoLong(payload.dueDate))]);
  rows.push(["Total", esc(formatCents(payload.totalCents))]);
  if (payload.amountPaidCents !== 0) {
    rows.push(["Received", esc(formatCents(payload.amountPaidCents))]);
  }
  rows.push(["Balance due", `<strong>${esc(formatCents(balanceCents))}</strong>`]);

  const tableRows = rows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e5e5;font-family:ui-monospace,monospace;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#666;width:140px">${label}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e5e5;font-family:system-ui,sans-serif;font-size:15px;color:#0A0A0A">${value}</td>
        </tr>`,
    )
    .join("");

  const greeting = payload.contactName
    ? `Hi ${esc(payload.contactName.split(" ")[0] || payload.contactName)},`
    : "Hello,";

  return `<!doctype html>
<html><body style="margin:0;background:#FAFAF7;font-family:system-ui,sans-serif;color:#0A0A0A">
  <div style="max-width:560px;margin:24px auto;background:#FFFFFF;border:1px solid #0A0A0A">
    <div style="background:#0A0A0A;color:#FFFFFF;padding:14px 20px;font-family:ui-monospace,monospace;font-size:12px;letter-spacing:0.14em;text-transform:uppercase">
      ${esc(payload.fromName)} &middot; Invoice ${esc(payload.number)}
    </div>
    <div style="padding:20px 8px">
      <p style="font-size:16px;line-height:1.5;margin:0 12px 16px">${greeting}</p>
      <p style="font-size:15px;line-height:1.6;margin:0 12px 16px">
        Your invoice is ready. You can view, print, or save a PDF of it from the link below.
      </p>
      <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">
        ${tableRows}
      </table>
      <div style="padding:18px 12px 8px">
        <a href="${esc(url)}"
           style="display:inline-block;background:#8A6414;color:#FFFFFF;padding:12px 20px;font-family:ui-monospace,monospace;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;text-decoration:none">
          View invoice &rarr;
        </a>
      </div>
      <p style="font-size:13px;line-height:1.6;margin:8px 12px 0;color:#666">
        ${payload.fromPhone ? `Questions? Call ${esc(payload.fromPhone)}.` : ""}
        ${payload.fromEmail ? `Or reply to this email.` : ""}
      </p>
    </div>
    <div style="background:#0A0A0A;color:#FAFAF7;padding:12px 20px;font-family:ui-monospace,monospace;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;opacity:0.8">
      Anytown
    </div>
  </div>
</body></html>`;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
