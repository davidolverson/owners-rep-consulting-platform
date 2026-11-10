/**
 * Booking notifications: one to Alex, one to the person who booked.
 *
 * Env-gated exactly like lib/notify-lead.ts, and for the same reason - the same
 * three states (no env, NOTIFY_EMAIL only, both) with a structured console line
 * in every case so an appointment is never invisible. NEVER THROWS: callers do
 * `void notifyNewBooking(...)`, and a mail outage must not lose a booking that
 * is already committed to the database.
 *
 * TWO THINGS THAT ARE NOT OPTIONAL IN THE HTML
 *
 *  1. NO FLEX AND NO GRID. Outlook renders through Word's HTML engine, which
 *     supports neither. Layout is tables and inline styles or it is broken in
 *     the one inbox a Anytown contractor's clients actually use.
 *
 *  2. EVERY INTERPOLATED VALUE GOES THROUGH esc(). A client controls their own
 *     name and topic text; unescaped, those become markup in Alex's inbox.
 *
 * The client's confirmation carries the .ics as an attachment so it lands in a
 * real calendar, and the manage link so they can move or cancel without a phone
 * call. The manage link is the ONLY place the token appears.
 */

import { contact } from "@/lib/contact";
import { headerSafe, indentBlock, textRows } from "@/lib/email-safe";
import { formatLeadSource, phoneConsentLabel } from "@/lib/leads-display";
import { buildIcs } from "@/lib/scheduling/ics";
import {
  formatDayLong,
  formatRange,
  type MinuteOfDay,
} from "@/lib/scheduling/time";
import { getPublishedRate } from "@/lib/queries/settings";
import type { PublishedRate } from "@/lib/rate";
import {
  billingSentence,
  cancellationSentence,
} from "@/lib/scheduling/settings";
import {
  meetingPreferenceLabels,
  type MeetingPreference,
} from "@/lib/validators/booking";

const DEFAULT_FROM = "Acme Advisory <leads@example.com>";

export type BookingPayload = {
  id: string;
  slotDate: string;
  startMinute: MinuteOfDay;
  durationMinutes: number;
  kindLabel: string;
  fullName: string;
  email: string;
  phone: string;
  consentAt?: Date | null;
  consentPhone?: string | null;
  topic?: string | null;
  projectLocation?: string | null;
  meetingPreference?: MeetingPreference | string | null;
  source?: string | null;
  manageToken?: string | null;
};

function appBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ?? "https://example.com"
  ).replace(/\/+$/, "");
}

/** The client's self-service link. Outside /admin so the auth proxy leaves it alone. */
export function manageBookingUrl(token: string, baseUrl?: string): string {
  return `${(baseUrl ?? appBaseUrl()).replace(/\/+$/, "")}/b/${token}`;
}

function whenLine(b: BookingPayload): string {
  return `${formatDayLong(b.slotDate)}, ${formatRange(b.startMinute, b.durationMinutes)} Eastern`;
}

function meetingLabel(b: BookingPayload): string {
  const pref = b.meetingPreference;
  if (!pref) return "Not specified";
  return meetingPreferenceLabels[pref as MeetingPreference] ?? String(pref);
}

function icsAttachment(
  b: BookingPayload,
  opts: { cancelled?: boolean; sequence?: number } = {},
): { filename: string; content: string }[] {
  const ics = buildIcs({
    uid: `booking-${b.id}@example.com`,
    date: b.slotDate,
    startMinute: b.startMinute,
    durationMinutes: b.durationMinutes,
    summary: `Consultation - Acme Advisory`,
    description: b.topic?.trim()
      ? `What we are covering: ${b.topic.trim()}`
      : "Construction consulting with Alex Builder.",
    location: b.projectLocation?.trim() || "Anytown",
    organizerName: "Alex Builder",
    organizerEmail: contact.email,
    cancelled: opts.cancelled,
    sequence: opts.sequence,
  });
  if (!ics) return [];
  return [
    {
      filename: "consultation.ics",
      content: Buffer.from(ics, "utf8").toString("base64"),
    },
  ];
}

async function send(body: Record<string, unknown>, tag: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "<unreadable>");
      console.error(`[${tag}] resend ${res.status}: ${text.slice(0, 500)}`);
      return;
    }
    console.log(`[${tag}] sent`);
  } catch (err) {
    console.error(`[${tag}] network error`, err);
  }
}

// ---------------------------------------------------------------------------
// Owner notification
// ---------------------------------------------------------------------------

export async function notifyNewBooking(b: BookingPayload): Promise<void> {
  const to = process.env.NOTIFY_EMAIL;
  const from = process.env.NOTIFY_FROM ?? DEFAULT_FROM;

  const logLine = {
    msg: "[booking] new consultation booked",
    id: b.id,
    when: whenLine(b),
    length: b.kindLabel,
    name: b.fullName,
    email: b.email,
    phone: b.phone,
    // Whoever reads this alert is the person about to pick up the phone, so the
    // call-only status travels with the number, never separately.
    phoneConsent: phoneConsentLabel({
      phone: b.phone,
      consentAt: b.consentAt ?? null,
      consentPhone: b.consentPhone ?? null,
    }),
    meeting: meetingLabel(b),
    location: b.projectLocation ?? null,
    source: formatLeadSource(b.source),
  };

  // EMAIL-005. This used to log unconditionally, so every booking wrote a
  // person's name, email, phone and consent status to the container log even
  // when the email went out fine. lib/notify-lead.ts logs the equivalent line
  // ONLY when the channel cannot deliver - operator visibility exactly when it
  // would otherwise be lost, and no PII on the routine path. These two were
  // written to the same documented pattern and this one had drifted off it.
  const canSend = Boolean(to) && Boolean(process.env.RESEND_API_KEY);
  if (!canSend) console.log(JSON.stringify(logLine));

  if (!to) return;
  if (!process.env.RESEND_API_KEY) {
    console.warn(
      "[notifyNewBooking] NOTIFY_EMAIL set but RESEND_API_KEY missing — email skipped.",
    );
    return;
  }
  console.log(`[booking] new consultation booked ${b.id}`);

  const rows: [string, string][] = [
    ["When", whenLine(b)],
    ["Length", b.kindLabel],
    ["Name", b.fullName],
    ["Email", b.email],
    ["Phone", `${b.phone} (${logLine.phoneConsent})`],
    ["Meeting", meetingLabel(b)],
    ["Location", b.projectLocation?.trim() || "Not given"],
    ["Source", formatLeadSource(b.source)],
    ["Topic", b.topic?.trim() || "Not given"],
  ];

  await send(
    {
      from,
      to: [to],
      // EMAIL-001 / EMAIL-002. `textRows` collapses control characters in a
      // single-line value and indents a value that genuinely has newlines - so
      // a 2000-character topic stays readable and still cannot forge a row.
      subject: `Booked: ${headerSafe(b.fullName)} — ${formatDayLong(b.slotDate)}, ${formatRange(b.startMinute, b.durationMinutes)}`,
      text: textRows(rows),
      html: ownerHtml(rows),
      reply_to: b.email,
      attachments: icsAttachment(b),
    },
    "notifyNewBooking",
  );
}

function ownerHtml(rows: [string, string][]): string {
  const body = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 16px 6px 0;font:12px/1.4 monospace;color:#666;text-transform:uppercase;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;font:15px/1.5 Arial,sans-serif;color:#111">${esc(v)}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f3ef">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #ddd">
<tr><td style="padding:20px 24px;background:#111;color:#fff;font:bold 14px/1.4 monospace;letter-spacing:.08em">NEW CONSULTATION BOOKED</td></tr>
<tr><td style="padding:20px 24px"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${body}</table></td></tr>
</table></body></html>`;
}

// ---------------------------------------------------------------------------
// Client confirmation
// ---------------------------------------------------------------------------

export async function sendBookingConfirmation(
  b: BookingPayload,
): Promise<void> {
  const from = process.env.NOTIFY_FROM ?? DEFAULT_FROM;
  const replyTo = process.env.NOTIFY_EMAIL;

  if (!process.env.RESEND_API_KEY) {
    console.log(
      JSON.stringify({
        msg: "[booking] client confirmation skipped (no RESEND_API_KEY)",
        id: b.id,
        to: b.email,
      }),
    );
    return;
  }

  const manageUrl = b.manageToken ? manageBookingUrl(b.manageToken) : null;

  /**
   * The live rate, not a constant.
   *
   * This email is the single worst surface on the site to quote a stale price:
   * a page corrects itself on the next request, and this sits in a client's
   * inbox forever as a written promise about what an hour costs. getPublishedRate
   * swallows its own failures and falls back, so a settings outage degrades the
   * sentence rather than losing the confirmation.
   */
  const rate = await getPublishedRate();

  const textLines = [
    `You're on the calendar, ${headerSafe(b.fullName)}.`,
    "",
    whenLine(b),
    `${b.kindLabel} with Alex Builder, Acme Advisory.`,
    "",
    billingSentence(rate),
    "",
    cancellationSentence(),
  ];
  if (manageUrl) textLines.push("", `Your booking: ${manageUrl}`);
  textLines.push("", `Questions: ${contact.phoneDisplay} or ${contact.email}`);

  await send(
    {
      from,
      to: [b.email],
      subject: `Confirmed: ${formatDayLong(b.slotDate)} at ${formatRange(b.startMinute, b.durationMinutes).split(" to ")[0]}`,
      text: textLines.join("\n"),
      html: clientHtml(b, manageUrl, rate),
      ...(replyTo ? { reply_to: replyTo } : {}),
      attachments: icsAttachment(b),
    },
    "sendBookingConfirmation",
  );
}

function clientHtml(
  b: BookingPayload,
  manageUrl: string | null,
  rate: PublishedRate,
): string {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#faf8f4">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e3ded4">
  <tr><td style="padding:20px 24px;background:#111;color:#fff;font:bold 13px/1.4 monospace;letter-spacing:.08em">ACME ADVISORY</td></tr>
  <tr><td style="padding:28px 24px 8px;font:600 22px/1.3 Georgia,serif;color:#111">You're on the calendar.</td></tr>
  <tr><td style="padding:0 24px 20px;font:15px/1.6 Arial,sans-serif;color:#444">Thanks, ${esc(b.fullName)}. Here are the details.</td></tr>
  <tr><td style="padding:0 24px">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border:1px solid #e3ded4;background:#faf8f4">
      <tr><td style="padding:16px 18px;font:600 17px/1.4 Arial,sans-serif;color:#111">${esc(whenLine(b))}</td></tr>
      <tr><td style="padding:0 18px 16px;font:14px/1.5 Arial,sans-serif;color:#666">${esc(b.kindLabel)} with Alex Builder${b.projectLocation?.trim() ? ` &middot; ${esc(b.projectLocation.trim())}` : ""}</td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:20px 24px 0;font:14px/1.6 Arial,sans-serif;color:#444">${esc(billingSentence(rate))}</td></tr>
  <tr><td style="padding:14px 24px 0;font:14px/1.6 Arial,sans-serif;color:#444">${esc(cancellationSentence())}</td></tr>
  ${
    manageUrl
      ? `<tr><td style="padding:22px 24px 0"><a href="${esc(manageUrl)}" style="display:inline-block;background:#b8322f;color:#fff;padding:12px 22px;font:bold 13px/1 Arial,sans-serif;text-decoration:none;letter-spacing:.04em">VIEW OR CHANGE THIS BOOKING</a></td></tr>`
      : ""
  }
  <tr><td style="padding:24px;font:13px/1.6 Arial,sans-serif;color:#777">Questions before then? Call ${esc(contact.phoneDisplay)} or reply to this email.</td></tr>
</table></body></html>`;
}

// ---------------------------------------------------------------------------
// Cancellation
// ---------------------------------------------------------------------------

export async function notifyBookingCancelled(
  b: BookingPayload,
  by: "client" | "office",
  reason?: string | null,
): Promise<void> {
  const from = process.env.NOTIFY_FROM ?? DEFAULT_FROM;
  const to = process.env.NOTIFY_EMAIL;

  // EMAIL-005, same rule as notifyNewBooking: the name and the client's
  // free-text reason only go to the log when no email will carry them.
  const canSend = Boolean(process.env.RESEND_API_KEY);
  console.log(
    JSON.stringify({
      msg: "[booking] cancelled",
      id: b.id,
      by,
      when: whenLine(b),
      ...(canSend ? {} : { name: b.fullName, reason: reason ?? null }),
    }),
  );

  if (!canSend) return;

  // A cancelled event with the same UID removes it from a calendar that already
  // accepted the invite. SEQUENCE must climb or the client ignores the update.
  const attachments = icsAttachment(b, { cancelled: true, sequence: 1 });
  const when = whenLine(b);

  // The office always hears about it. The client only hears about it when the
  // OFFICE cancelled - telling someone their own click worked is noise.
  if (to) {
    await send(
      {
        from,
        to: [to],
        subject: `Cancelled: ${headerSafe(b.fullName)} — ${when}`,
        // The reason is free text the CLIENT wrote on /b/<token>. Indented, so
        // it cannot forge the lines around it (EMAIL-002).
        text: `${headerSafe(b.fullName)} cancelled.\n\n${when}\n${reason?.trim() ? `Reason:\n${indentBlock(reason.trim())}` : "No reason given."}\n\nThe slot is open again.`,
        html: ownerHtml([
          ["Cancelled", when],
          ["Name", b.fullName],
          ["Email", b.email],
          ["Phone", b.phone],
          ["By", by === "client" ? "The client" : "The office"],
          ["Reason", reason?.trim() || "Not given"],
        ]),
        attachments,
      },
      "notifyBookingCancelled",
    );
  }

  if (by === "office") {
    await send(
      {
        from,
        to: [b.email],
        subject: `Cancelled: ${when}`,
        text: [
          `${headerSafe(b.fullName)}, we've had to cancel this consultation.`,
          "",
          when,
          reason?.trim() ? `\n${indentBlock(reason.trim())}` : "",
          "",
          `Call ${contact.phoneDisplay} and we'll find another time.`,
        ].join("\n"),
        html: `<!doctype html><html><body style="margin:0;padding:24px;background:#faf8f4">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e3ded4">
<tr><td style="padding:20px 24px;background:#111;color:#fff;font:bold 13px/1.4 monospace;letter-spacing:.08em">ACME ADVISORY</td></tr>
<tr><td style="padding:26px 24px 10px;font:600 20px/1.3 Georgia,serif;color:#111">This consultation is cancelled.</td></tr>
<tr><td style="padding:0 24px 8px;font:15px/1.6 Arial,sans-serif;color:#444">${esc(when)}</td></tr>
${reason?.trim() ? `<tr><td style="padding:0 24px 8px;font:15px/1.6 Arial,sans-serif;color:#444">${esc(reason.trim())}</td></tr>` : ""}
<tr><td style="padding:16px 24px 26px;font:15px/1.6 Arial,sans-serif;color:#444">Call ${esc(contact.phoneDisplay)} or reply here and we'll find another time.</td></tr>
</table></body></html>`,
        ...(to ? { reply_to: to } : {}),
        attachments,
      },
      "notifyBookingCancelled.client",
    );
  }
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
