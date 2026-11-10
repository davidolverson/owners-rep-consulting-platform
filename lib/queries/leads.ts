import { and, asc, desc, eq, ilike, isNull, or, type SQL } from "drizzle-orm";

import {
  consultingLeadStatuses,
  isConsultingLeadStatus,
  type ConsultingLeadStatus,
} from "@/lib/consulting-lead-status";
import { db } from "@/lib/db";
import { leadAttachments, leads, type Lead } from "@/lib/db/schema/leads";

type Status = Lead["status"];
type Kind = NonNullable<Lead["leadKind"]>;

const ALL_STATUSES: Status[] = ["new", "contacted", "quoted", "won", "lost"];
const ALL_KINDS: Kind[] = ["remodel", "consulting", "network"];

export function isLeadStatus(value: string | undefined): value is Status {
  return !!value && ALL_STATUSES.includes(value as Status);
}

/**
 * Which business line a ?kind= query param is asking for.
 *
 * Note the asymmetry this guard cannot express and callers must respect: every
 * row written before 2026-08-04 has lead_kind NULL, so filtering on
 * `lead_kind = 'remodel'` would hide the entire back catalogue. listLeads
 * filters remodel as "not consulting" for that reason.
 */
export function isLeadKind(value: string | undefined): value is Kind {
  return !!value && ALL_KINDS.includes(value as Kind);
}

export function isConsultingStatusParam(
  value: string | undefined,
): value is ConsultingLeadStatus {
  return isConsultingLeadStatus(value);
}

export async function listLeads(
  opts: {
    status?: Status;
    consultingStatus?: ConsultingLeadStatus;
    kind?: Kind;
    q?: string;
    limit?: number;
  } = {},
) {
  const limit = opts.limit ?? 100;
  const clauses: SQL[] = [];

  if (opts.kind === "network") {
    // Network rows always carry the kind explicitly - there is no legacy
    // NULL-means-network case, so this is a plain equality and not the
    // NULL-aware dance the remodel branch needs.
    clauses.push(eq(leads.leadKind, "network"));
    if (opts.status) clauses.push(eq(leads.status, opts.status));
  } else if (opts.kind === "consulting") {
    clauses.push(eq(leads.leadKind, "consulting"));
    // Consulting rows keep the legacy remodel funnel status column for the
    // shared table, but the operator-facing disposition is consulting_status.
    // Filtering by the remodel status enum when kind=consulting hides accepted
    // / waitlisted work behind "quoted" / "won" labels that never apply.
    if (opts.consultingStatus) {
      clauses.push(eq(leads.consultingStatus, opts.consultingStatus));
    }
  } else {
    if (opts.status) clauses.push(eq(leads.status, opts.status));

    if (opts.kind === "remodel") {
      // NULL is a legacy remodel row, and `<> 'consulting'` is NULL-false in SQL,
      // so ask the question the other way round. Naming the two values it DOES
      // want is also what keeps network rows out of this filter for free - a
      // negation would have had to be widened when the third line arrived.
      const notConsulting = or(
        isNull(leads.leadKind),
        eq(leads.leadKind, "remodel"),
      );
      if (notConsulting) clauses.push(notConsulting);
    }
  }

  const q = opts.q?.trim();
  if (q) {
    const like = `%${q}%`;
    const search = or(
      ilike(leads.fullName, like),
      ilike(leads.email, like),
      ilike(leads.projectLocation, like),
    );
    if (search) clauses.push(search);
  }

  return db
    .select()
    .from(leads)
    .where(clauses.length ? and(...clauses) : undefined)
    .orderBy(desc(leads.createdAt))
    .limit(limit);
}

export async function getLead(id: string) {
  const [row] = await db
    .select()
    .from(leads)
    .where(eq(leads.id, id))
    .limit(1);
  return row ?? null;
}

/**
 * Photo metadata for a lead (NOT the bytes — keeps the detail page light).
 * Defensive: returns [] if the table doesn't exist yet (deploy-before-migration)
 * so the admin lead page never white-screens.
 */
export async function getLeadAttachments(leadId: string) {
  try {
    return await db
      .select({
        id: leadAttachments.id,
        filename: leadAttachments.filename,
        contentType: leadAttachments.contentType,
        byteSize: leadAttachments.byteSize,
        createdAt: leadAttachments.createdAt,
      })
      .from(leadAttachments)
      .where(eq(leadAttachments.leadId, leadId))
      .orderBy(asc(leadAttachments.createdAt));
  } catch (err) {
    console.error("[getLeadAttachments] failed", err);
    return [];
  }
}

/** Full attachment row (incl. bytes) for the protected serving route. */
export async function getLeadAttachment(id: string) {
  try {
    const [row] = await db
      .select()
      .from(leadAttachments)
      .where(eq(leadAttachments.id, id))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getLeadAttachment] failed", err);
    return null;
  }
}

export async function leadCountsByStatus(kind?: Kind) {
  // Phase 1 has low volume; this is a single trivial scan.
  // Replace with a SQL group-by when volume justifies it.
  const clauses: SQL[] = [];
  if (kind === "consulting") {
    clauses.push(eq(leads.leadKind, "consulting"));
  } else if (kind === "network") {
    clauses.push(eq(leads.leadKind, "network"));
  } else if (kind === "remodel") {
    const notConsulting = or(
      isNull(leads.leadKind),
      eq(leads.leadKind, "remodel"),
    );
    if (notConsulting) clauses.push(notConsulting);
  }

  const all = await db
    .select({ status: leads.status })
    .from(leads)
    .where(clauses.length ? and(...clauses) : undefined);
  const counts: Record<Status, number> = {
    new: 0,
    contacted: 0,
    quoted: 0,
    won: 0,
    lost: 0,
  };
  for (const row of all) counts[row.status]++;
  return counts;
}

/**
 * Disposition tallies for the consulting line only.
 *
 * NULL consulting_status is treated as `new` — that is how the detail form
 * seeds the control, and counting NULL separately would split "arrived and
 * untouched" into two buckets the operator cannot tell apart.
 */
export async function leadCountsByConsultingStatus() {
  const all = await db
    .select({ consultingStatus: leads.consultingStatus })
    .from(leads)
    .where(eq(leads.leadKind, "consulting"));

  const counts = Object.fromEntries(
    consultingLeadStatuses.map((s) => [s, 0]),
  ) as Record<ConsultingLeadStatus, number>;

  for (const row of all) {
    const key = row.consultingStatus ?? "new";
    if (isConsultingLeadStatus(key)) counts[key]++;
  }
  return counts;
}
