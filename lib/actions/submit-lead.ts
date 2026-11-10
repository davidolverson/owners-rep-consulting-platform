"use server";

import { headers } from "next/headers";

import { consentColumns } from "@/lib/consent/record";
import { db } from "@/lib/db";
import { leadAttachments, leads } from "@/lib/db/schema/leads";
import {
  budgetFromProjectValueBand,
  leadBusinessLine,
  NETWORK_LEAD_SENTINELS,
} from "@/lib/leads-display";
import { isPublishedNetworkKey } from "@/lib/queries/network";
import { notifyNewLead, sendCustomerConfirmation } from "@/lib/notify-lead";
import { checkRate } from "@/lib/rate-limit";
import { verifyDeclaredImageType } from "@/lib/upload-signature";
import {
  leadInputSchema,
  MAX_PHOTO_BYTES,
  type LeadInput,
  type PhotoInput,
} from "@/lib/validators/lead";

export type SubmitLeadResult =
  | { ok: true; leadId: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

// Anti-spam thresholds. Humans take longer than 2.5s to fill 8 fields;
// bots typically submit in < 500ms.
const MIN_FILL_MS = 2_500;
const RATE_MAX = 3;
const RATE_WINDOW_MS = 10 * 60 * 1_000;

async function clientIp(): Promise<string> {
  const h = await headers();
  const xff = h.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]!.trim();
  return h.get("x-real-ip") ?? "unknown";
}

/** Decoded byte length of a base64 string (ignoring padding). */
function base64ByteLength(b64: string): number {
  const len = b64.length;
  if (len === 0) return 0;
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((len * 3) / 4) - padding;
}

async function saveAttachments(
  leadId: string,
  photos: PhotoInput[],
): Promise<void> {
  const rows = photos
    // Server-side size guard — the schema bounds the string; this bounds bytes.
    .filter((p) => base64ByteLength(p.dataBase64) <= MAX_PHOTO_BYTES)
    // SEC-001: the declared type is client-supplied and is later echoed back as
    // the Content-Type when an admin views the attachment. This is the only one
    // of the three upload paths reachable by an UNAUTHENTICATED submitter.
    //
    // Dropping a bad photo rather than failing the whole submission is
    // deliberate and matches the size filter directly above: a lead is a
    // business record we want even if an attachment is unusable, and a prospect
    // should not lose a filled-in enquiry because their phone produced
    // something we could not identify.
    .filter((p) => verifyDeclaredImageType(p.dataBase64, p.contentType).ok)
    .map((p) => ({
      leadId,
      filename: p.filename,
      contentType: p.contentType,
      byteSize: base64ByteLength(p.dataBase64),
      dataBase64: p.dataBase64,
    }));

  /**
   * A drop is deliberate (above) but it must not be INVISIBLE.
   *
   * The prospect's browser downscales through a canvas, so the bytes it sends
   * are a genuine re-encode and this filter should essentially never fire for a
   * real submitter. That is exactly why a silent drop is bad: if it starts
   * happening it means either the client pipeline broke or somebody is probing
   * the upload path, and both look identical to nobody-noticing. No lead data
   * is logged - a count and a filename are enough to tell those two apart.
   */
  if (rows.length < photos.length) {
    console.warn("[submitLead] dropped unusable attachments", {
      leadId,
      offered: photos.length,
      stored: rows.length,
      rejected: photos
        .filter(
          (p) =>
            base64ByteLength(p.dataBase64) > MAX_PHOTO_BYTES ||
            !verifyDeclaredImageType(p.dataBase64, p.contentType).ok,
        )
        .map((p) => ({
          filename: p.filename.slice(0, 80),
          declared: p.contentType,
          bytes: base64ByteLength(p.dataBase64),
        })),
    });
  }

  if (rows.length === 0) return;
  await db.insert(leadAttachments).values(rows);
}

export async function submitLead(
  input: LeadInput,
): Promise<SubmitLeadResult> {
  const parsed = leadInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }

  // 1. Honeypot — a real user never fills this hidden field.
  if (parsed.data._honeypot && parsed.data._honeypot.trim().length > 0) {
    console.warn("[submitLead] honeypot tripped", {
      ip: await clientIp(),
      length: parsed.data._honeypot.length,
    });
    // Return a generic success so the bot moves on without retrying.
    return { ok: true, leadId: "00000000-0000-0000-0000-000000000000" };
  }

  // 2. Min-fill-time — bots typically submit instantly. Missing timestamp
  // fails closed: optional used to let scripted clients skip the check.
  if (!parsed.data._formLoadedAt) {
    return {
      ok: false,
      error: "Whoa, that was fast. Take a beat and submit again.",
    };
  }
  {
    const elapsed = Date.now() - parsed.data._formLoadedAt;
    // Future timestamps used to skip the check entirely (`elapsed < 0`).
    if (elapsed < 0 || elapsed < MIN_FILL_MS) {
      console.warn("[submitLead] min-fill-time tripped", {
        ip: await clientIp(),
        elapsed,
      });
      return {
        ok: false,
        error: "Whoa, that was fast. Take a beat and submit again.",
      };
    }
  }

  // 3. Rate limit per IP.
  const ip = await clientIp();
  const rate = checkRate(`lead:${ip}`, {
    max: RATE_MAX,
    windowMs: RATE_WINDOW_MS,
  });
  if (!rate.allowed) {
    const minutes = Math.ceil(rate.retryAfterMs / 60_000);
    return {
      ok: false,
      error: `Too many requests from this network. Try again in ${minutes} min, or call us.`,
    };
  }

  // 4. TCPA consent record.
  //
  // The tick on its own is not the record. The timestamp is generated HERE, by
  // the server — a browser clock is not evidence, so the client never sends one
  // and nothing here would accept one. The exact number the tick was given for
  // is stored beside it, because consent attaches to the NUMBER, not the person.
  //
  // This deliberately does NOT reject a phone submitted without the tick, the
  // way the sibling sites with an optional phone field do. The phone on this
  // form is mandatory, so rejecting would break the funnel and lose the lead
  // outright, and the box may not be made required either — consent cannot be a
  // condition of service. Unconsented rows are call-only: a human may return
  // the call, but nobody may text or autodial them. Every surface that displays
  // the number says which of the two it is.
  //
  // Built by consentColumns() rather than field by field: the timestamp, the
  // number, and the disclosure version are one record, and assembling them
  // inline is how a row ends up with two of the three.
  const consent = consentColumns(
    parsed.data.phoneConsent === true,
    parsed.data.phone,
  );

  // 5. Business line + the budget mirror.
  //
  // `leads.estimated_budget` is NOT NULL and is read on six surfaces. The
  // consulting form does not ask for a fee budget (hourly work has none) - it
  // asks how big the project is - so the stored budget is DERIVED here from the
  // project-value band rather than trusted from the client. The client sets the
  // same value for its own validation; re-deriving on the server means a
  // tampered payload cannot store a budget that contradicts the band the
  // inquirer actually picked. The mapping widens, never narrows: see
  // budgetFromProjectValueBand in lib/leads-display.ts.
  const leadKind = parsed.data.leadKind ?? "remodel";
  const line = leadBusinessLine(leadKind);
  const isConsulting = line === "consulting";
  const isNetwork = line === "network";

  /**
   * 5b. A network enquiry may only name a destination that is PUBLISHED.
   *
   * The key reaches the form through a query string. The locked-key list in
   * the validator stops arbitrary strings; it does not stop a real key being
   * used to raise interest in a destination that is still a draft, which is
   * how an unpublished business relationship ends up in an email to Alex and
   * in a lead record. Checked here, server-side, against the database - never
   * against the client's word for it.
   */
  if (isNetwork) {
    const key = parsed.data.networkInterestKey;
    if (!key || !(await isPublishedNetworkKey(key))) {
      return {
        ok: false,
        error: "That destination is not available right now.",
        fieldErrors: {
          networkInterestKey: ["Pick one of the listed destinations."],
        },
      };
    }
  }

  /**
   * The three NOT NULL construction columns a network enquiry cannot answer.
   *
   * Derived HERE rather than trusted from the client, the same rule the
   * consulting budget mirror follows: a tampered payload must not be able to
   * store a location or a budget that looks like something a person typed.
   * See NETWORK_LEAD_SENTINELS for why these are sentinels and not answers.
   */
  const serviceType = isNetwork
    ? NETWORK_LEAD_SENTINELS.serviceType
    : parsed.data.serviceType;
  const projectLocation = isNetwork
    ? NETWORK_LEAD_SENTINELS.projectLocation
    : parsed.data.projectLocation;
  const estimatedBudget = isNetwork
    ? NETWORK_LEAD_SENTINELS.estimatedBudget
    : isConsulting
      ? budgetFromProjectValueBand(parsed.data.projectValueBand)
      : parsed.data.estimatedBudget;

  // The two network columns, or null on every other line. The database
  // enforces the same pairing (leads_network_key_matches_kind); this is what
  // stops a consulting row ever reaching it with one set.
  const networkColumns = {
    networkInterestKey: isNetwork
      ? (parsed.data.networkInterestKey ?? null)
      : null,
    networkRequestType: isNetwork
      ? (parsed.data.networkRequestType ?? null)
      : null,
  };

  try {
    const [row] = await db
      .insert(leads)
      .values({
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        phone: parsed.data.phone,
        serviceType,
        projectLocation,
        projectDetails: parsed.data.projectDetails,
        estimatedBudget,
        preferredTimeline: parsed.data.preferredTimeline,
        source: parsed.data.source || null,
        ...consent,
        leadKind,
        ...networkColumns,
        // Only ever set on a consulting row. A remodel submission that somehow
        // carried them would be storing answers to questions it never asked.
        consultingEngagement: isConsulting
          ? (parsed.data.consultingEngagement ?? null)
          : null,
        clientRole: isConsulting ? (parsed.data.clientRole ?? null) : null,
        projectValueBand: isConsulting
          ? (parsed.data.projectValueBand ?? null)
          : null,
      })
      .returning({ id: leads.id });

    if (!row) {
      return {
        ok: false,
        error: "We couldn't save your request. Please try again.",
      };
    }

    // Persist any attached site photos. Best-effort: a photo failure (or a
    // not-yet-migrated table) must never lose the lead itself.
    if (parsed.data.photos?.length) {
      void saveAttachments(row.id, parsed.data.photos).catch((err) =>
        console.error("[submitLead] attachment save failed", err),
      );
    }

    // Fire-and-forget — notify failures never block the user's response.
    // notifyNewLead is internally catch-safe but belt-and-suspenders here.
    void notifyNewLead({
      id: row.id,
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      serviceType,
      projectLocation,
      projectDetails: parsed.data.projectDetails,
      estimatedBudget,
      preferredTimeline: parsed.data.preferredTimeline,
      source: parsed.data.source || null,
      // Whoever reads this alert is the person about to make the call.
      ...consent,
      leadKind,
      ...networkColumns,
      consultingEngagement: isConsulting
        ? (parsed.data.consultingEngagement ?? null)
        : null,
      clientRole: isConsulting ? (parsed.data.clientRole ?? null) : null,
      projectValueBand: isConsulting
        ? (parsed.data.projectValueBand ?? null)
        : null,
    }).catch((err) => console.error("[notifyNewLead] uncaught", err));

    // Instant confirmation to the customer (speed-to-lead). Fire-and-forget.
    void sendCustomerConfirmation({
      id: row.id,
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      serviceType,
      projectLocation,
      projectDetails: parsed.data.projectDetails,
      estimatedBudget,
      preferredTimeline: parsed.data.preferredTimeline,
      leadKind,
      ...networkColumns,
    }).catch((err) =>
      console.error("[sendCustomerConfirmation] uncaught", err),
    );

    return { ok: true, leadId: row.id };
  } catch (err) {
    console.error("submitLead failed", err);
    return {
      ok: false,
      error:
        "Something went wrong on our end. Please call us or try again in a few minutes.",
    };
  }
}
