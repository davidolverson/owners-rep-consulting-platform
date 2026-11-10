/**
 * Display helpers for lead attribution. The raw `source` is a compact tag like
 * "ref:realtor", "utm:google/cpc/spring", or "referrer:brokerage.example.com".
 */
export function formatLeadSource(source: string | null | undefined): string {
  if (!source) return "Direct";
  if (source.startsWith("ref:")) return `Referral · ${source.slice(4)}`;
  if (source.startsWith("utm:")) return `Campaign · ${source.slice(4)}`;
  if (source.startsWith("referrer:")) return `Referrer · ${source.slice(9)}`;
  return source;
}

/** A lead that came in through a ?ref tag (realtor pages, partner links). */
export function isReferralSource(source: string | null | undefined): boolean {
  return !!source && source.startsWith("ref:");
}

// ---- Business line ---------------------------------------------------------

/**
 * Whether this row came in through the consulting practice rather than the
 * remodel funnel.
 *
 * NULL is remodel, deliberately. Every row written before 2026-08-04 has no
 * lead_kind at all, and the remodel form never sets one, so "not consulting"
 * is the only reading that is true for both. Never test `leadKind !== null`.
 */
export function isConsultingLead(
  leadKind: string | null | undefined,
): boolean {
  return leadKind === "consulting";
}

/**
 * Whether this row came in through the connected-network door.
 *
 * Same shape and same reason as isConsultingLead: an exact match on the one
 * string, never `!== "consulting"`. A row is network only if it says so.
 */
export function isNetworkLead(leadKind: string | null | undefined): boolean {
  return leadKind === "network";
}

/**
 * The three business lines, as one classifier.
 *
 * WHY THIS EXISTS. Every display surface used to ask one boolean question -
 * "is this consulting?" - and treat the answer "no" as remodel. That reading
 * was true while there were two lines. With three it silently files every
 * network enquiry as a remodel job, complete with a budget band and a
 * construction subject line, on the six surfaces that render a lead.
 *
 * So the question is no longer a boolean. Call sites switch on this, and the
 * exhaustive return type makes a fourth line a compile error rather than a
 * wrong label.
 */
export type LeadBusinessLine = "remodel" | "consulting" | "network";

export function leadBusinessLine(
  leadKind: string | null | undefined,
): LeadBusinessLine {
  if (leadKind === "consulting") return "consulting";
  if (leadKind === "network") return "network";
  // NULL and "remodel" alike. Every row before 2026-08-04 has no kind, and
  // remodel is the only reading that is true for both.
  return "remodel";
}

/**
 * THE COMPATIBILITY SENTINELS, AND WHY THEY ARE NOT ANSWERS.
 *
 * `leads` has five NOT NULL columns that were written for a construction job:
 * service_type, project_location, project_details, estimated_budget,
 * preferred_timeline. A network enquiry answers two of them honestly - the
 * visitor really does write a note and pick a timeline - and cannot answer the
 * other three, because nobody asked.
 *
 * They are filled with these fixed sentinels rather than made nullable,
 * because making an existing NOT NULL column nullable is a schema change that
 * would have to be audited across all FOUR surfaces that render a lead: the
 * admin list, the admin detail page, the owner notification email, and the
 * customer confirmation email.
 *
 * ⚠️ CORRECTED 2026-08-20. This said "six display surfaces and two exports",
 * and the two lead exports DO NOT EXIST. `lib/invoicing/csv.ts` is
 * invoice-only and reads no lead column; the sole CSV route handler is
 * `/admin/invoices/[id]/export`. The count had been repeated as fact and
 * would have sent the next person auditing this change hunting two files
 * that were never written. If a lead export is ever added, route it through
 * `csvCell` in lib/invoicing/csv.ts rather than growing a second injection
 * guard, branch it on leadBusinessLine, and make this five.
 *
 * The rule that makes the sentinels safe is the one in leadBusinessLine above:
 * every surface branches on the business line BEFORE rendering these columns,
 * so a network lead never shows a location or a budget at all.
 *
 * ⛔ Never widen these into something that reads like an answer. "Anytown,
 * ST" in project_location would be indistinguishable from a person typing it.
 * The value is deliberately not a place.
 */
export const NETWORK_LEAD_SENTINELS = {
  /** The service catalog does not apply. "other" is the existing catch-all. */
  serviceType: "other",
  /** Not a place, on purpose. Reads as a sentinel in a raw table dump. */
  projectLocation: "n/a - network enquiry",
  /** Hourly advice has no fee budget and a network enquiry has no project. */
  estimatedBudget: "not_sure",
} as const;

/**
 * A consulting inquiry that arrived through the partner / collaboration door
 * rather than the client door. Both land in the same table; only the ?ref tag
 * on the link tells them apart, so this reads the source, not the kind.
 */
export function isPartnerSource(source: string | null | undefined): boolean {
  return source === "ref:partner" || !!source?.startsWith("ref:partner");
}

/**
 * The remodel budget band that best covers a consulting project-value band.
 *
 * WHY THIS EXISTS. `leads.estimated_budget` is NOT NULL and is read on six
 * display surfaces (admin list, admin detail, both notify emails, and the two
 * lead exports). The consulting form does not ask for a fee budget - hourly
 * work has none - it asks how big the project is. Rather than make an existing
 * NOT NULL column nullable and audit six call sites, the consulting answer is
 * mirrored into it here.
 *
 * The mapping is deliberately WIDENING, never narrowing: each value-band maps
 * to the smallest budget band that fully contains it, so the stored budget is
 * never a claim the inquirer did not make.
 *
 *   under_25k   -> 5k_25k     (a sub-$25K project cannot be a $100K+ budget)
 *   25k_100k    -> 25k_100k   (exact overlap)
 *   100k_500k   -> 100k_plus  (100k_plus is open-ended upward)
 *   500k_plus   -> 100k_plus  (same open-ended band)
 *   not_sure    -> not_sure   (the honest answer stays the honest answer)
 *
 * Anything unrecognised (including undefined, and a value band added later
 * without updating this map) falls through to `not_sure` rather than guessing.
 */
export type BudgetRangeKey =
  | "under_5k"
  | "5k_25k"
  | "25k_100k"
  | "100k_plus"
  | "not_sure";

// A Map, not an object literal, because the input is an untrusted string off a
// form: `({} as Record<string,string>)["toString"]` returns Object.prototype's
// function, and `?? "not_sure"` would happily let it through as the answer.
const BUDGET_BY_VALUE_BAND = new Map<string, BudgetRangeKey>([
  ["under_25k", "5k_25k"],
  ["25k_100k", "25k_100k"],
  ["100k_500k", "100k_plus"],
  ["500k_plus", "100k_plus"],
  ["not_sure", "not_sure"],
]);

export function budgetFromProjectValueBand(
  band: string | null | undefined,
): BudgetRangeKey {
  return (band ? BUDGET_BY_VALUE_BAND.get(band) : undefined) ?? "not_sure";
}

// ---- TCPA consent ----------------------------------------------------------

/** The three columns that together make up a lead's phone-consent record. */
export type PhoneConsentRecord = {
  phone: string;
  consentAt: Date | null | undefined;
  consentPhone: string | null | undefined;
};

/**
 * Whether this number may lawfully be texted or dialled by an automated system.
 *
 * Both halves are required. A timestamp with no number names nobody, and a
 * number with no timestamp is not a record.
 *
 * Consent attaches to the NUMBER, not the person, so a row whose `phone` has
 * since been corrected no longer matches the number the box was ticked for and
 * reads as unconsented — the alternative is silently inheriting permission for
 * a number nobody agreed to, which is exactly the $500-per-message failure.
 *
 * Never read `consentAt` on its own; always go through here.
 */
export function hasPhoneConsent(lead: PhoneConsentRecord): boolean {
  if (!lead.consentAt || !lead.consentPhone) return false;
  return lead.consentPhone.trim() === lead.phone.trim();
}

/**
 * Fixed consent labels shown on the admin lead views. Keep the wording stable:
 * staff learn to recognise the phrase rather than read it.
 *
 * The separator is a plain hyphen, not an em dash.
 */
export const MAY_TEXT_LABEL = "May call & text";
export const CALL_ONLY_LABEL = "CALL ONLY - no text/autodial consent";

/**
 * One line for whoever is about to pick up the phone. Every surface that shows
 * a lead's number shows this next to it: the person reading the alert is the
 * person about to make the call, and "call only" is the whole point.
 */
export function phoneConsentLabel(lead: PhoneConsentRecord): string {
  return hasPhoneConsent(lead) ? MAY_TEXT_LABEL : CALL_ONLY_LABEL;
}
