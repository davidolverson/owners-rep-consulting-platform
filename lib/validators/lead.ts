import { z } from "zod";

import { NETWORK_KEYS as networkKeys } from "@/lib/network";
import { networkRequestTypes } from "@/lib/validators/network";

export const serviceTypes = [
  "kitchen_remodel",
  "bath_remodel",
  "full_renovation",
  "addition",
  "exterior",
  "investor_flip",
  "other",
] as const;

/**
 * Display labels for the service_type enum. This site only submits "other"
 * now (the remodel service catalog moved with the build side to
 * acme-advisory) - the rest of the enum stays for schema
 * compatibility, never shown in the UI.
 */
export const serviceLabels: Record<(typeof serviceTypes)[number], string> = {
  kitchen_remodel: "Kitchen Remodels",
  bath_remodel: "Bath Remodels",
  full_renovation: "Full Renovations",
  addition: "Additions & ADUs",
  exterior: "Exteriors & Curb Appeal",
  investor_flip: "Investor Flips",
  other: "Something else",
};

export const timelines = [
  "asap",
  "within_30_days",
  "within_90_days",
  "flexible",
] as const;

export const budgetRanges = [
  "under_5k",
  "5k_25k",
  "25k_100k",
  "100k_plus",
  "not_sure",
] as const;

export const budgetLabels: Record<(typeof budgetRanges)[number], string> = {
  under_5k: "Under $5K",
  "5k_25k": "$5K – $25K",
  "25k_100k": "$25K – $100K",
  "100k_plus": "$100K+",
  not_sure: "Not sure yet",
};

export const timelineLabels: Record<(typeof timelines)[number], string> = {
  asap: "ASAP",
  within_30_days: "Within 30 days",
  within_90_days: "Within 90 days",
  flexible: "Flexible / no rush",
};

// ---- Consulting intake -----------------------------------------------------
// The second business line. Every one of these fields is OPTIONAL, and none of
// them uses `.default()`: z.infer returns the OUTPUT type, so a defaulted field
// is required on the way in and optional on the way out, which desyncs LeadInput
// from the input type react-hook-form resolves against. Optional-with-no-default
// keeps one type valid on both sides.
//
// Member lists are duplicated from the pgEnums in lib/db/schema/leads.ts on
// purpose (the schema module pulls in drizzle, which does not belong in a
// client bundle). tests/validators/lead.test.ts asserts the two agree.

export const leadKinds = ["remodel", "consulting", "network"] as const;
export type LeadKind = (typeof leadKinds)[number];

export const leadKindLabels: Record<LeadKind, string> = {
  remodel: "Remodel",
  consulting: "Consulting",
  network: "Network",
};

export const consultingEngagements = [
  "consultation",
  "coaching",
  "project_management",
  "not_sure",
] as const;
export type ConsultingEngagementKey = (typeof consultingEngagements)[number];

export const consultingEngagementLabels: Record<
  ConsultingEngagementKey,
  string
> = {
  consultation: "Consultation",
  coaching: "Coaching",
  // Display label only. The KEY `project_management` is the stored enum value
  // and is deliberately unchanged - renaming it would be a schema change and
  // would orphan every existing row. What a person picks in the form, and what
  // appears in the notification email, is the advisory wording.
  project_management: "Owner's advisory",
  not_sure: "Not sure yet",
};

export const clientRoles = [
  "homeowner",
  "investor",
  "builder",
  "agent",
  "other",
] as const;
export type ClientRole = (typeof clientRoles)[number];

export const clientRoleLabels: Record<ClientRole, string> = {
  homeowner: "Homeowner",
  investor: "Investor / flipper",
  builder: "Builder or contractor",
  agent: "Real estate agent",
  other: "Something else",
};

/**
 * How big the project is, not how much the advice costs. Consulting is hourly,
 * so a fee budget is the wrong question. Plain hyphens, never dashes.
 */
export const projectValueBands = [
  "under_25k",
  "25k_100k",
  "100k_500k",
  "500k_plus",
  "not_sure",
] as const;
export type ProjectValueBand = (typeof projectValueBands)[number];

export const projectValueBandLabels: Record<ProjectValueBand, string> = {
  under_25k: "Under $25K",
  "25k_100k": "$25K - $100K",
  "100k_500k": "$100K - $500K",
  "500k_plus": "$500K+",
  not_sure: "Not sure yet",
};

// Permissive US phone validator — actual formatting/normalization happens at
// the boundary. We just need something that looks vaguely callable.
const phoneRegex = /^[+()\-.\s\d]{7,32}$/;

// ---- Site-photo attachments ------------------------------------------------
// Photos are downscaled client-side before upload, so these caps are generous
// headroom rather than hard expectations. Shared by the client form, the
// server action, and the test suite so all three agree.
export const MAX_PHOTOS = 8;
/** Per-photo decoded byte ceiling (post-downscale). */
export const MAX_PHOTO_BYTES = 1_500_000;
/** Base64 inflates ~4/3; bound the encoded string so a bad client can't OOM us. */
export const MAX_PHOTO_B64_LEN = Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 256;
export const ACCEPTED_PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export type AcceptedPhotoType = (typeof ACCEPTED_PHOTO_TYPES)[number];

export const photoInputSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  contentType: z.enum(ACCEPTED_PHOTO_TYPES, {
    message: "Photos must be JPG, PNG, or WebP.",
  }),
  // Raw base64 (no data: URI prefix). Length-bounded as a cheap DoS guard.
  dataBase64: z
    .string()
    .min(1)
    .max(MAX_PHOTO_B64_LEN, "That photo is too large after processing."),
});
export type PhotoInput = z.infer<typeof photoInputSchema>;

export const leadInputBaseSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Please enter your name.")
    .max(120, "That name is unusually long — please trim it."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address.")
    .max(255),
  phone: z
    .string()
    .trim()
    .regex(phoneRegex, "Please enter a phone number we can reach you at."),
  // TCPA consent for the number above.
  //
  // Deliberately NOT required, and deliberately not a reason to reject the
  // submission. Consent may not be a condition of service, and the phone field
  // on this form is mandatory, so refusing an unticked submission would cost
  // the lead outright. An unticked row is call-only: see submit-lead.ts.
  //
  // Plain boolean rather than the "on"/"true" union the sibling sites use —
  // this form only ever reaches the server through a typed Server Action, never
  // a native multipart POST, so there is no string form to coerce. Undefined
  // and false both read as "not ticked", which is the safe default.
  phoneConsent: z.boolean().optional(),
  serviceType: z.enum(serviceTypes, {
    message: "Pick the service that best fits your project.",
  }),
  projectLocation: z
    .string()
    .trim()
    .min(3, "Where is the project?")
    .max(200),
  projectDetails: z
    .string()
    .trim()
    .min(15, "A sentence or two helps us scope the right crew.")
    .max(4000, "Please trim this to under 4,000 characters."),
  estimatedBudget: z.enum(budgetRanges, {
    message: "Pick a budget range so we can scope this properly.",
  }),
  preferredTimeline: z.enum(timelines, {
    message: "When would you like this to start?",
  }),
  // ---- Consulting intake (all optional) ------------------------------
  // Absent on every remodel submission. `leadKind` absent reads as "remodel".
  leadKind: z.enum(leadKinds).optional(),
  consultingEngagement: z.enum(consultingEngagements).optional(),
  clientRole: z.enum(clientRoles).optional(),
  projectValueBand: z.enum(projectValueBands).optional(),
  // Optional site photos. Downscaled + validated client-side; re-validated here.
  photos: z.array(photoInputSchema).max(MAX_PHOTOS).optional(),
  // Attribution string (ref tag / UTM / referrer host). Captured client-side.
  source: z.string().trim().max(160).optional(),
  // Anti-spam — never validated as "real" input, just gates on submit:
  //   _honeypot: empty for humans, anything for bots that fill all fields
  //   _formLoadedAt: client-side ms timestamp, used for min-fill-time
  _honeypot: z.string().max(200).optional(),
  _formLoadedAt: z.number().int().nonnegative().optional(),
  // ---- Network intake (all optional here, REQUIRED by kind below) ----
  // Which of the five connected destinations, and what they are actually
  // asking for. Absent on every consulting and remodel submission.
  networkInterestKey: z.enum(networkKeys).optional(),
  networkRequestType: z.enum(networkRequestTypes).optional(),
});

/**
 * ONE SCHEMA, THREE FIELD SETS, ENFORCED BOTH WAYS.
 *
 * The server rejects a payload whose fields do not match the business line it
 * claims: a network submission carrying a project-value band, or a consulting
 * submission carrying a destination key, is a tampered or a confused client
 * and storing it would produce a row the database CHECK constraints reject
 * anyway - but with a 500 instead of a field error.
 *
 * ⚠️ WHY NOT z.discriminatedUnion. The client resolves this schema through
 * react-hook-form, and z.infer returns the OUTPUT type: a union output does
 * not describe the single flat form state the component holds, so the resolver
 * and the component would disagree about which fields exist. That is the same
 * class of desync the comment above `leadKinds` warns about with `.default()`.
 * A flat object plus an explicit refinement gives the same rejection with one
 * type valid on both sides.
 */
export const leadInputSchema = leadInputBaseSchema.superRefine((v, ctx) => {
  const kind = v.leadKind ?? "remodel";

  if (kind === "network") {
    if (!v.networkInterestKey) {
      ctx.addIssue({
        code: "custom",
        path: ["networkInterestKey"],
        message: "Pick which destination you are asking about.",
      });
    }
    if (!v.networkRequestType) {
      ctx.addIssue({
        code: "custom",
        path: ["networkRequestType"],
        message: "Tell us what you are asking for.",
      });
    }
    // Construction answers do not belong on a network enquiry. Rejected
    // rather than dropped: a payload carrying them did not come from this
    // form, and silently accepting it would store answers nobody was asked.
    for (const field of [
      "consultingEngagement",
      "clientRole",
      "projectValueBand",
    ] as const) {
      if (v[field] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: "That question does not apply to a network enquiry.",
        });
      }
    }
    if (v.photos?.length) {
      ctx.addIssue({
        code: "custom",
        path: ["photos"],
        message: "A network enquiry does not take site photos.",
      });
    }
    return;
  }

  // Consulting and remodel: the network columns must be absent. The database
  // says the same thing (leads_network_key_matches_kind); this says which
  // field, before the insert.
  for (const field of ["networkInterestKey", "networkRequestType"] as const) {
    if (v[field] !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: [field],
        message: "That field belongs to a network enquiry.",
      });
    }
  }
});

export type LeadInput = z.infer<typeof leadInputSchema>;
