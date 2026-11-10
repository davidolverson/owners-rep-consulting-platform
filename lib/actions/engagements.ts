"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { engagements } from "@/lib/db/schema/invoicing";
import { refuseEngagementStatus } from "@/lib/jurisdiction/require-gate";
import {
  engagementInputSchema,
  engagementStatuses,
  type EngagementInput,
} from "@/lib/validators/engagement";

/**
 * An engagement is one named piece of work for one client. Its title prints in
 * the "Product or service" column, and it carries the two numbers an invoice
 * snapshots at build time: the hourly rate and the agreed expense markup.
 *
 * updateEngagement is DELIBERATELY allowed to change hourlyRateCents and
 * expenseMarkupBps at any time. That is the entire point of snapshotting: a
 * raise applies to work invoiced from now on and cannot reach back into a
 * document a client already holds. Nobody should ever "fix" this by adding a
 * recompute of issued invoices.
 */

export type EngagementActionResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

function revalidate(clientId?: string, id?: string) {
  revalidatePath("/admin/clients");
  if (clientId) revalidatePath(`/admin/clients/${clientId}`);
  if (clientId && id) {
    revalidatePath(`/admin/clients/${clientId}/engagements/${id}`);
  }
}

function parse(input: unknown): EngagementActionResult | EngagementInput {
  const parsed = engagementInputSchema.safeParse(input);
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

function clean(input: EngagementInput) {
  return {
    clientId: input.clientId,
    title: input.title,
    code: input.code ?? null,
    description: input.description ?? null,
    hourlyRateCents: input.hourlyRateCents,
    expenseMarkupBps: input.expenseMarkupBps,
    defaultTermsNetDays: input.defaultTermsNetDays,
    status: input.status,
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
  };
}

export async function createEngagement(
  input: unknown,
): Promise<EngagementActionResult> {
  await requireSession();
  const parsed = parse(input);
  if ("ok" in parsed) return parsed;

  /**
   * A brand-new engagement cannot have a review yet, because the review points
   * at an engagement id that does not exist. So creation is only permitted
   * into a non-billable status, and the operator records the review and then
   * activates. That ordering is the point: the gate comes before the work, not
   * after it.
   */
  const refusal = await refuseEngagementStatus(null, parsed.status);
  if (refusal) return { ok: false, error: refusal };

  try {
    const [row] = await db
      .insert(engagements)
      .values(clean(parsed))
      .returning({ id: engagements.id });
    revalidate(parsed.clientId, row!.id);
    return { ok: true, id: row!.id };
  } catch (err) {
    console.error("createEngagement failed", err);
    return {
      ok: false,
      error: "Couldn't save that engagement. If you used a code, check it isn't already taken.",
    };
  }
}

export async function updateEngagement(
  id: string,
  input: unknown,
): Promise<EngagementActionResult> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) {
    return { ok: false, error: "Invalid id." };
  }
  const parsed = parse(input);
  if ("ok" in parsed) return parsed;

  const refusal = await refuseEngagementStatus(id, parsed.status);
  if (refusal) return { ok: false, error: refusal };

  try {
    await db
      .update(engagements)
      .set({ ...clean(parsed), updatedAt: new Date() })
      .where(eq(engagements.id, id));
    revalidate(parsed.clientId, id);
    return { ok: true, id };
  } catch (err) {
    console.error("updateEngagement failed", err);
    return {
      ok: false,
      error: "Couldn't update that engagement. If you used a code, check it isn't already taken.",
    };
  }
}

export async function setEngagementStatus(
  id: string,
  status: string,
): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  const parsedStatus = z.enum(engagementStatuses).safeParse(status);
  if (!parsedStatus.success) return { ok: false };

  /**
   * The quiet path. `updateEngagement` goes through a form somebody is looking
   * at; this one is a dropdown on a list, and it is the easiest way to move an
   * unscreened engagement into a billable state without noticing.
   */
  const refusal = await refuseEngagementStatus(id, parsedStatus.data);
  if (refusal) return { ok: false, error: refusal };

  try {
    const [row] = await db
      .update(engagements)
      .set({ status: parsedStatus.data, updatedAt: new Date() })
      .where(eq(engagements.id, id))
      .returning({ clientId: engagements.clientId });
    revalidate(row?.clientId, id);
    return { ok: true };
  } catch (err) {
    console.error("setEngagementStatus failed", err);
    return { ok: false };
  }
}
