/**
 * New-lead notification. Env-gated so this works in three states:
 *
 *   1. No env set         → console.log a structured one-liner. the owner still
 *                            sees every lead in the Coolify container logs.
 *   2. NOTIFY_EMAIL only  → console.log + warn that the email channel isn't
 *                            wired (missing RESEND_API_KEY).
 *   3. Both env set       → POST to Resend's REST API with a templated email.
 *
 * Never throws — caller does `void notifyNewLead(...)` so a notify failure
 * never breaks the lead submission. Errors land in stderr for triage.
 *
 * Required env to enable email:
 *   RESEND_API_KEY    — re_... from resend.com/api-keys
 *   NOTIFY_EMAIL      — destination (the owner's inbox)
 * Optional:
 *   NOTIFY_FROM       — sending address. Must be on a Resend-verified
 *                       domain. Defaults to "Acme Advisory <leads@example.com>"
 *                       which won't deliver until the domain is verified.
 */

import { contact } from "@/lib/contact";
import { headerSafe, indentBlock } from "@/lib/email-safe";
import {
  formatLeadSource,
  hasPhoneConsent,
  isConsultingLead,
  leadBusinessLine,
  phoneConsentLabel,
} from "@/lib/leads-display";
import { NETWORK_DISPLAY_NAMES, type NetworkKey } from "@/lib/network";
import {
  networkRequestTypeLabels,
  type NetworkRequestType,
} from "@/lib/validators/network";
import {
  budgetLabels,
  clientRoleLabels,
  consultingEngagementLabels,
  projectValueBandLabels,
  serviceLabels,
  timelineLabels,
  type ClientRole,
  type ConsultingEngagementKey,
  type LeadKind,
  type ProjectValueBand,
} from "@/lib/validators/lead";

export type NewLeadPayload = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  serviceType: keyof typeof serviceLabels;
  projectLocation: string;
  projectDetails: string;
  estimatedBudget: keyof typeof budgetLabels;
  preferredTimeline: keyof typeof timelineLabels;
  source?: string | null;
  // TCPA consent record. Absent/null means the box was not ticked, which makes
  // the number CALL-ONLY. Read via `phoneConsentLabel`, never directly.
  consentAt?: Date | null;
  consentPhone?: string | null;
  // Second business line. Absent/null reads as "remodel" - never as "unknown".
  leadKind?: LeadKind | null;
  consultingEngagement?: ConsultingEngagementKey | null;
  clientRole?: ClientRole | null;
  projectValueBand?: ProjectValueBand | null;
  // Third business line. Both are set together or not at all - the database
  // says so, and the renderers below rely on it.
  networkInterestKey?: NetworkKey | null;
  networkRequestType?: NetworkRequestType | null;
  createdAt?: Date;
};

const DEFAULT_FROM = "Acme Advisory <leads@example.com>";

/**
 * Consent status for a lead payload, normalized for the display helpers.
 * Legacy rows (and any caller that omits the fields) come out as call-only,
 * which is the only safe reading for a record that does not exist.
 */
function consentRecord(lead: NewLeadPayload) {
  return {
    phone: lead.phone,
    consentAt: lead.consentAt ?? null,
    consentPhone: lead.consentPhone ?? null,
  };
}

/**
 * The consulting answers, already labelled, or [] for a remodel lead.
 *
 * Returned as label/value pairs so the text and HTML renderers cannot drift:
 * one place decides what a consulting alert says, both renderers print it.
 * A field the inquirer skipped is omitted entirely rather than printed as
 * "Not specified" - a blank row invites the reader to fill it in from memory.
 */
function consultingRows(lead: NewLeadPayload): [string, string][] {
  if (!isConsultingLead(lead.leadKind)) return [];
  const rows: [string, string][] = [];
  if (lead.clientRole) rows.push(["Who", clientRoleLabels[lead.clientRole]]);
  if (lead.consultingEngagement) {
    rows.push(["Needs", consultingEngagementLabels[lead.consultingEngagement]]);
  }
  if (lead.projectValueBand) {
    rows.push([
      "Project value",
      projectValueBandLabels[lead.projectValueBand],
    ]);
  }
  return rows;
}

/**
 * The network answers, already labelled, or [] for any other line.
 *
 * Same contract as consultingRows: one place decides what the alert says, both
 * renderers print it. The destination name comes from NETWORK_DISPLAY_NAMES
 * rather than a database read - this runs fire-and-forget after the response
 * has gone, and an alert that fails because a query failed is an alert nobody
 * gets.
 */
function networkRows(lead: NewLeadPayload): [string, string][] {
  if (!isNetworkLeadPayload(lead)) return [];
  const rows: [string, string][] = [];
  if (lead.networkInterestKey) {
    rows.push([
      "Destination",
      NETWORK_DISPLAY_NAMES[lead.networkInterestKey] ??
        lead.networkInterestKey,
    ]);
  }
  if (lead.networkRequestType) {
    rows.push(["Asking for", networkRequestTypeLabels[lead.networkRequestType]]);
  }
  return rows;
}

function isNetworkLeadPayload(lead: NewLeadPayload): boolean {
  return leadBusinessLine(lead.leadKind) === "network";
}

/**
 * ⛔ THE THREE CONSTRUCTION COLUMNS ARE SENTINELS ON A NETWORK ROW.
 *
 * service_type, project_location and estimated_budget are NOT NULL, so a
 * network enquiry stores fixed placeholders in them (NETWORK_LEAD_SENTINELS).
 * Printing them would tell Alex a network enquiry is an "other" job in
 * "n/a - network enquiry" with a budget - three facts nobody stated. Every
 * renderer asks this before emitting those rows.
 */
function showsConstructionFields(lead: NewLeadPayload): boolean {
  return !isNetworkLeadPayload(lead);
}

export async function notifyNewLead(lead: NewLeadPayload): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_EMAIL;
  const from = process.env.NOTIFY_FROM ?? DEFAULT_FROM;

  // One classifier, three lines. The `isConsultingLead` boolean that used to
  // sit here was left behind by the two-line era and is now dead: every
  // branch below asks which of the three this is, not whether it is one.
  const line = leadBusinessLine(lead.leadKind);

  // 1. No destination at all — always log so the operator sees the lead.
  const logLine = {
    msg:
      line === "consulting"
        ? "[lead] new consulting inquiry received"
        : line === "network"
          ? "[lead] new network enquiry received"
          : "[lead] new lead received",
    id: lead.id,
    kind: line,
    name: lead.fullName,
    email: lead.email,
    phone: lead.phone,
    phoneConsent: phoneConsentLabel(consentRecord(lead)),
    ...(showsConstructionFields(lead)
      ? {
          service: serviceLabels[lead.serviceType],
          location: lead.projectLocation,
          budget: budgetLabels[lead.estimatedBudget],
        }
      : {}),
    timeline: timelineLabels[lead.preferredTimeline],
    source: formatLeadSource(lead.source),
    ...Object.fromEntries(consultingRows(lead)),
    ...Object.fromEntries(networkRows(lead)),
  };

  if (!to) {
    console.log(JSON.stringify(logLine));
    return;
  }

  if (!apiKey) {
    console.log(JSON.stringify(logLine));
    console.warn(
      "[notifyNewLead] NOTIFY_EMAIL set but RESEND_API_KEY missing — email skipped.",
    );
    return;
  }

  // 2. Email path. Build a plain-text + HTML pair.
  // The subject says which business line it is, because the two need different
  // openings and Alex triages these on a phone.
  // headerSafe on fullName: EMAIL-001. It is free text from an unauthenticated
  // form and this is a header-shaped field.
  const who = headerSafe(lead.fullName);
  const subject =
    line === "consulting"
      ? `New consulting inquiry — ${who} · ${
          lead.consultingEngagement
            ? consultingEngagementLabels[lead.consultingEngagement]
            : "Engagement TBD"
        }`
      : line === "network"
        ? // Names the destination, because "who is this about" is the first
          // thing Alex needs and the answer is not Acme Advisory.
          `New network enquiry — ${who} · ${
            lead.networkInterestKey
              ? headerSafe(NETWORK_DISPLAY_NAMES[lead.networkInterestKey])
              : "Destination TBD"
          }`
        : `New lead — ${who} · ${serviceLabels[lead.serviceType]}`;
  const text = renderText(lead);
  const html = renderHtml(lead);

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
        text,
        html,
        reply_to: lead.email,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "<unreadable>");
      console.error(
        `[notifyNewLead] resend ${res.status}: ${body.slice(0, 500)}`,
      );
      return;
    }

    console.log(`[notifyNewLead] sent to ${to} for lead ${lead.id}`);
  } catch (err) {
    console.error("[notifyNewLead] network error", err);
  }
}

/**
 * Instant confirmation to the CUSTOMER who submitted the form. Speed-to-lead:
 * an immediate, branded "we got it, here's what's next" beats a competitor who
 * replies the next day.
 *
 * Env-gated on RESEND_API_KEY (same key as the owner notify). With no key it's
 * a no-op log — never throws, never blocks submission. Replies route to the
 * owner inbox (NOTIFY_EMAIL) so the customer can just hit reply.
 */
export async function sendCustomerConfirmation(
  lead: NewLeadPayload,
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_FROM ?? DEFAULT_FROM;
  const replyTo = process.env.NOTIFY_EMAIL;

  if (!apiKey) {
    console.log(
      JSON.stringify({
        msg: "[lead] customer confirmation skipped (no RESEND_API_KEY)",
        to: lead.email,
      }),
    );
    return;
  }

  const subject =
    leadBusinessLine(lead.leadKind) === "consulting"
      ? "We got your request — Acme Advisory Consulting"
      : "We got your request — Acme Advisory";
  const text = renderCustomerText(lead);
  const html = renderCustomerHtml(lead);

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [lead.email],
        subject,
        text,
        html,
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "<unreadable>");
      console.error(
        `[sendCustomerConfirmation] resend ${res.status}: ${body.slice(0, 500)}`,
      );
      return;
    }

    console.log(
      `[sendCustomerConfirmation] sent to ${lead.email} for lead ${lead.id}`,
    );
  } catch (err) {
    console.error("[sendCustomerConfirmation] network error", err);
  }
}

function renderCustomerText(lead: NewLeadPayload): string {
  const first = headerSafe(lead.fullName).split(" ")[0] || "there";
  const line = leadBusinessLine(lead.leadKind);
  const consulting = line === "consulting";
  return [
    `Hi ${first},`,
    ``,
    consulting
      ? `Thanks for reaching out to Acme Advisory. We've got your request and Alex reads these himself. You'll hear back within one business day.`
      : line === "network"
        ? // Deliberately promises nothing about the destination. An
          // introduction depends on somebody else agreeing to take it, and
          // this email must not commit them. BUSINESS_SCOPE.
          `Thanks for reaching out to Acme Advisory. We've got your request and Alex reads these himself. You'll hear back within one business day about the destination you asked about.`
        : `Thanks for reaching out to Acme Advisory. We've got your request and a real person will be in touch within one business day.`,
    ``,
    `Here's what you sent us:`,
    ...(consulting && lead.consultingEngagement
      ? [`Engagement: ${consultingEngagementLabels[lead.consultingEngagement]}`]
      : []),
    ...networkRows(lead).map(
      ([label, value]) => `${`${label}:`.padEnd(11)}${headerSafe(value)}`,
    ),
    ...(showsConstructionFields(lead)
      ? [
          `Service:   ${serviceLabels[lead.serviceType]}`,
          `Location:  ${headerSafe(lead.projectLocation)}`,
        ]
      : []),
    `Timeline:  ${timelineLabels[lead.preferredTimeline]}`,
    ``,
    `Need to reach us sooner? Call or text ${contact.phoneDisplay}.`,
    ``,
    `Talk soon,`,
    `Acme Advisory`,
    // Was "Anytown · Licensed & Insured". The credential half is removed:
    // no licence or insurance evidence has been supplied, and this signature
    // put the claim in writing into every prospect's inbox.
    `Anytown`,
  ].join("\n");
}

function renderCustomerHtml(lead: NewLeadPayload): string {
  const first = esc(lead.fullName.split(" ")[0] || "there");
  const networkLines = networkRows(lead)
    .map(
      ([label, value]) =>
        `<p style="margin:2px 0;font-size:15px"><strong>${esc(label)}:</strong> ${esc(value)}</p>`,
    )
    .join("");
  const constructionLines = showsConstructionFields(lead)
    ? `<p style="margin:2px 0;font-size:15px"><strong>Service:</strong> ${esc(serviceLabels[lead.serviceType])}</p>
        <p style="margin:2px 0;font-size:15px"><strong>Location:</strong> ${esc(lead.projectLocation)}</p>`
    : "";
  return `<!doctype html>
<html><body style="margin:0;background:#FAFAF7;font-family:system-ui,sans-serif;color:#0A0A0A">
  <div style="max-width:560px;margin:24px auto;background:#FFFFFF;border:1px solid #0A0A0A">
    <div style="background:#8A6414;color:#FFFFFF;padding:14px 20px;font-family:ui-monospace,monospace;font-size:12px;letter-spacing:0.14em;text-transform:uppercase">
      Acme Advisory · Request Received
    </div>
    <div style="padding:24px 20px">
      <p style="font-size:16px;line-height:1.5;margin:0 0 16px">Hi ${first},</p>
      <p style="font-size:16px;line-height:1.6;margin:0 0 16px">
        Thanks for reaching out. We've got your request and a real person will be
        in touch <strong>within one business day</strong> with the next step.
      </p>
      <div style="border:1px solid #e5e5e5;padding:12px 16px;margin:0 0 16px">
        <div style="font-family:ui-monospace,monospace;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#666;margin-bottom:8px">What you sent us</div>
        ${
          isConsultingLead(lead.leadKind) && lead.consultingEngagement
            ? `<p style="margin:2px 0;font-size:15px"><strong>Engagement:</strong> ${esc(consultingEngagementLabels[lead.consultingEngagement])}</p>`
            : ""
        }
        ${networkLines}
        ${constructionLines}
        <p style="margin:2px 0;font-size:15px"><strong>Timeline:</strong> ${esc(timelineLabels[lead.preferredTimeline])}</p>
      </div>
      <p style="font-size:15px;line-height:1.6;margin:0 0 8px">
        Need us sooner? Call or text
        <a href="tel:${contact.phoneTel}" style="color:#7A4A22;font-weight:600">${esc(contact.phoneDisplay)}</a>.
      </p>
    </div>
    <div style="background:#0A0A0A;color:#FAFAF7;padding:12px 20px;font-family:ui-monospace,monospace;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;opacity:0.8">
      Anytown
    </div>
  </div>
</body></html>`;
}

function renderText(lead: NewLeadPayload): string {
  const line = leadBusinessLine(lead.leadKind);
  const consulting = line === "consulting";
  const extra = [...consultingRows(lead), ...networkRows(lead)].map(
    ([label, value]) => `${`${label}:`.padEnd(11)}${headerSafe(value)}`,
  );
  // EMAIL-002. Every value below is a SINGLE-LINE field, so a newline in one is
  // structure, not content: unguarded, a submitter writes their own `Admin:`
  // line at column 0 and the owner clicks it. The free-text block further down
  // keeps its newlines and is indented instead.
  return [
    consulting
      ? `New consulting inquiry — Acme Advisory`
      : line === "network"
        ? `New network enquiry — Acme Advisory`
        : `New lead — Acme Advisory`,
    ``,
    `Name:      ${headerSafe(lead.fullName)}`,
    `Email:     ${headerSafe(lead.email)}`,
    `Phone:     ${headerSafe(lead.phone)} — ${phoneConsentLabel(consentRecord(lead))}`,
    ...extra,
    // ⛔ Omitted entirely on a network row: see showsConstructionFields.
    ...(showsConstructionFields(lead)
      ? [
          `Service:   ${serviceLabels[lead.serviceType]}`,
          `Location:  ${headerSafe(lead.projectLocation)}`,
          // On a consulting row this budget is mirrored from the project-value
          // band, not something the inquirer typed. See
          // budgetFromProjectValueBand.
          `Budget:    ${budgetLabels[lead.estimatedBudget]}${
            consulting ? " (from project value)" : ""
          }`,
        ]
      : []),
    `Timeline:  ${timelineLabels[lead.preferredTimeline]}`,
    `Source:    ${headerSafe(formatLeadSource(lead.source))}`,
    ``,
    `Details:`,
    indentBlock(lead.projectDetails),
    ``,
    `—`,
    `Reply to this email to respond directly to the customer.`,
    `Admin: https://example.com/admin/leads/${lead.id}`,
  ].join("\n");
}

function renderHtml(lead: NewLeadPayload): string {
  // Keep it brutalist + readable in every email client.
  // The consent line sits directly under the number, not in a footnote: the
  // person reading this email is the person about to dial or text it.
  const record = consentRecord(lead);
  const mayText = hasPhoneConsent(record);
  // Bronze for "may text" (a normal accent state); the real error/oxblood
  // token for "may not text" -- this is a compliance restriction, not brand
  // decoration, so it borrows --error rather than the gold accent color.
  const consentLine = `<div style="margin-top:4px;font-family:ui-monospace,monospace;font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:${
    mayText ? "#7A4A22" : "#8B2331"
  }">${esc(phoneConsentLabel(record))}</div>`;

  const line = leadBusinessLine(lead.leadKind);
  const consulting = line === "consulting";

  const rows: [string, string][] = [
    ["Name", esc(lead.fullName)],
    ["Email", `<a href="mailto:${esc(lead.email)}">${esc(lead.email)}</a>`],
    [
      "Phone",
      `<a href="tel:${esc(lead.phone.replace(/[^\d+]/g, ""))}">${esc(lead.phone)}</a>${consentLine}`,
    ],
    ...[...consultingRows(lead), ...networkRows(lead)].map(
      ([label, value]) => [label, esc(value)] as [string, string],
    ),
    ...(showsConstructionFields(lead)
      ? ([
          ["Service", esc(serviceLabels[lead.serviceType])],
          ["Location", esc(lead.projectLocation)],
          [
            "Budget",
            esc(
              `${budgetLabels[lead.estimatedBudget]}${
                consulting ? " (from project value)" : ""
              }`,
            ),
          ],
        ] as [string, string][])
      : []),
    ["Timeline", esc(timelineLabels[lead.preferredTimeline])],
    ["Source", esc(formatLeadSource(lead.source))],
  ];

  const tableRows = rows
    .map(
      ([label, val]) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e5e5;font-family:ui-monospace,monospace;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#666;width:120px">${label}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e5e5;font-family:system-ui,sans-serif;font-size:15px;color:#0A0A0A">${val}</td>
        </tr>`,
    )
    .join("");

  return `<!doctype html>
<html><body style="margin:0;background:#FAFAF7;font-family:system-ui,sans-serif;color:#0A0A0A">
  <div style="max-width:560px;margin:24px auto;background:#FFFFFF;border:1px solid #0A0A0A">
    <div style="background:#8A6414;color:#FFFFFF;padding:14px 20px;font-family:ui-monospace,monospace;font-size:12px;letter-spacing:0.14em;text-transform:uppercase">
      Acme Advisory · ${consulting ? "New Consulting Inquiry" : line === "network" ? "New Network Enquiry" : "New Lead"}
    </div>
    <div style="padding:20px 8px">
      <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%">
        ${tableRows}
      </table>
      <div style="padding:16px 12px">
        <div style="font-family:ui-monospace,monospace;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#666;margin-bottom:8px">Details</div>
        <div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#0A0A0A;white-space:pre-wrap">${esc(lead.projectDetails)}</div>
      </div>
      <div style="padding:0 12px 8px">
        <a href="https://example.com/admin/leads/${esc(lead.id)}"
           style="display:inline-block;background:#0A0A0A;color:#FFFFFF;padding:10px 18px;font-family:ui-monospace,monospace;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;text-decoration:none">
          Open in admin →
        </a>
      </div>
    </div>
    <div style="background:#0A0A0A;color:#FAFAF7;padding:12px 20px;font-family:ui-monospace,monospace;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;opacity:0.8">
      Reply to respond directly · Anytown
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
