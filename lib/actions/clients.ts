"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/session";
import {
  consentColumns,
  consentTransition,
  preserveConsent,
  recordConsentEvent,
  type ConsentColumns,
} from "@/lib/consent/record";
import { db } from "@/lib/db";
import { clients } from "@/lib/db/schema/invoicing";
import { clientInputSchema, type ClientInput } from "@/lib/validators/client";

/**
 * Consulting clients (the "Bill to" block).
 *
 * Shape is lifted verbatim from lib/actions/testimonials.ts: requireSession()
 * first, safeParse, flattened fieldErrors, try/catch around the db call, a
 * discriminated result, never a throw to the client and never a redirect.
 *
 * There is deliberately no deleteClient. The engagements FK is RESTRICT, so a
 * delete would be a loud database error anyway; `archived` is the affordance.
 */

export type ClientActionResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

function revalidate(id?: string) {
  revalidatePath("/admin/clients");
  if (id) revalidatePath(`/admin/clients/${id}`);
  revalidatePath("/admin/invoices");
}

function parse(input: unknown): ClientActionResult | ClientInput {
  const parsed = clientInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
  }
  return parsed.data;
}

type ConsentRecord = ConsentColumns;

/**
 * TCPA consent record.
 *
 * Consent attaches to the NUMBER, not the person, and the timestamp is always
 * the SERVER's clock - a browser clock is not evidence. Three rules:
 *
 *   box unticked, or no phone     -> both columns NULL (call-only)
 *   box ticked, same number as an
 *     existing consent record     -> keep the ORIGINAL timestamp; re-saving an
 *                                    unrelated field must not refresh the date
 *                                    the client actually agreed
 *   box ticked, new/changed number -> stamp now, against that exact number
 *
 * The disclosure VERSION travels with each of those three cases, because
 * 47 CFR 64.1200(f)(9)(i) makes consent an agreement to specific words. The
 * preserved case is the one that matters most: carrying an old consent forward
 * must carry its ORIGINAL version too. Re-stamping it with today's version
 * would claim the client agreed to wording they never saw.
 *
 * Any SMS path must go through evaluateSendEligibility() in
 * lib/consent/eligibility.ts against the row's CURRENT phone and any live
 * suppression, never against consentAt alone.
 */
function consentFor(
  phone: string | null,
  ticked: boolean,
  existing?: ConsentRecord | null,
): ConsentRecord {
  if (!ticked || !phone) return consentColumns(false, "");
  if (existing?.consentAt && existing.consentPhone === phone) {
    return preserveConsent(existing);
  }
  return consentColumns(true, phone);
}

/** Optional text columns: "" and undefined both mean "not provided" -> NULL. */
function clean(input: ClientInput) {
  return {
    displayName: input.displayName,
    contactName: input.contactName,
    companyName: input.companyName ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    streetLine1: input.streetLine1 ?? null,
    streetLine2: input.streetLine2 ?? null,
    city: input.city ?? null,
    state: input.state ?? null,
    postalCode: input.postalCode ?? null,
    country: input.country,
    notes: input.notes ?? null,
    archived: input.archived,
    leadId: input.leadId ?? null,
  };
}

/**
 * Who to name on a consent event. The session's email if there is one, and a
 * stable marker otherwise - never an empty string, because `actor` is NOT NULL
 * and an unattributed consent record is only marginally better than none.
 */
function actorFrom(session: { user?: { email?: string | null } | null }): string {
  return session.user?.email?.trim() || "admin";
}

export async function createClient(input: unknown): Promise<ClientActionResult> {
  const session = await requireSession();
  const parsed = parse(input);
  if ("ok" in parsed) return parsed;

  try {
    const values = clean(parsed);
    const consent = consentFor(values.phone, parsed.phoneConsent === true);
    // CONSENT-001: the row and its evidence are written together or not at all.
    const row = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(clients)
        .values({ ...values, ...consent })
        .returning({ id: clients.id });
      const action = consentTransition(null, consent);
      if (action) {
        await recordConsentEvent(tx, {
          subjectType: "client",
          subjectId: created!.id,
          action,
          columns: consent,
          actor: actorFrom(session),
          note: "client created",
        });
      }
      return created!;
    });
    revalidate(row.id);
    return { ok: true, id: row.id };
  } catch (err) {
    console.error("createClient failed", err);
    return { ok: false, error: "Couldn't save that client. Try again." };
  }
}

export async function updateClient(
  id: string,
  input: unknown,
): Promise<ClientActionResult> {
  const session = await requireSession();
  if (!z.string().uuid().safeParse(id).success) {
    return { ok: false, error: "Invalid id." };
  }
  const parsed = parse(input);
  if ("ok" in parsed) return parsed;

  try {
    const [existing] = await db
      .select({
        consentAt: clients.consentAt,
        consentPhone: clients.consentPhone,
        // Needed so preserveConsent() can carry the ORIGINAL version forward.
        // Selecting only two of the three would null the version on every edit,
        // and the CHECK constraint would then reject the update - loudly, which
        // is the good outcome, but the fix is to read all three.
        consentDisclosureVersion: clients.consentDisclosureVersion,
      })
      .from(clients)
      .where(eq(clients.id, id))
      .limit(1);
    if (!existing) return { ok: false, error: "That client no longer exists." };

    const values = clean(parsed);
    const consent = consentFor(values.phone, parsed.phoneConsent === true, existing);

    /*
     * CONSENT-001. The three columns are still allowed to go back to NULL -
     * they are the CURRENT state, and unticking the box on an unchanged number
     * is a genuine revocation that must not keep reading as consent.
     *
     * What was missing is that nothing recorded the transition, so editing a
     * phone number destroyed the only evidence the person ever consented. The
     * event below is written in the SAME transaction as the update: if the
     * evidence cannot be stored, the state change does not commit either.
     */
    await db.transaction(async (tx) => {
      await tx
        .update(clients)
        .set({ ...values, ...consent, updatedAt: new Date() })
        .where(eq(clients.id, id));

      const action = consentTransition(existing, consent);
      if (action) {
        await recordConsentEvent(tx, {
          subjectType: "client",
          subjectId: id,
          action,
          columns: consent,
          // A withdrawal names the number the consent APPLIED to, which the
          // new columns no longer carry.
          phoneOverride: action === "withdrawn" ? existing.consentPhone : undefined,
          actor: actorFrom(session),
          note:
            action === "withdrawn" && values.phone !== existing.consentPhone
              ? "phone number changed on the client record"
              : undefined,
        });
      }
    });
    revalidate(id);
    return { ok: true, id };
  } catch (err) {
    console.error("updateClient failed", err);
    return { ok: false, error: "Couldn't update that client. Try again." };
  }
}

export async function setClientArchived(
  id: string,
  archived: boolean,
): Promise<{ ok: boolean }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  try {
    await db
      .update(clients)
      .set({ archived, updatedAt: new Date() })
      .where(eq(clients.id, id));
    revalidate(id);
    return { ok: true };
  } catch (err) {
    console.error("setClientArchived failed", err);
    return { ok: false };
  }
}
