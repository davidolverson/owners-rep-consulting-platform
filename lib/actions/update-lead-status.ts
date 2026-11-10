"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/session";
import { consultingLeadStatuses } from "@/lib/consulting-lead-status";
import { db } from "@/lib/db";
import { leads } from "@/lib/db/schema/leads";

const inputSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["new", "contacted", "quoted", "won", "lost"]),
});

export type UpdateLeadStatusResult =
  | { ok: true }
  | { ok: false; error: string };

export async function updateLeadStatus(
  input: z.infer<typeof inputSchema>,
): Promise<UpdateLeadStatusResult> {
  await requireSession();

  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid input." };
  }

  try {
    await db
      .update(leads)
      .set({ status: parsed.data.status, updatedAt: new Date() })
      .where(eq(leads.id, parsed.data.id));

    revalidatePath("/admin/leads");
    revalidatePath(`/admin/leads/${parsed.data.id}`);
    return { ok: true };
  } catch (err) {
    console.error("updateLeadStatus failed", err);
    return { ok: false, error: "Couldn't update the status. Try again." };
  }
}

const consultingInputSchema = z.object({
  id: z.string().uuid(),
  consultingStatus: z.enum(consultingLeadStatuses),
});

/**
 * Move a consulting lead's disposition.
 *
 * Separate from updateLeadStatus on purpose. The two vocabularies mean
 * different things, and one action that quietly accepted either would be how
 * "quoted" ends up on a consulting lead again.
 *
 * The legacy `status` column is deliberately NOT touched: a remodel row's
 * history stays exactly as it was recorded, and a consulting row simply never
 * had a meaningful value there.
 */
export async function updateConsultingLeadStatus(
  input: z.infer<typeof consultingInputSchema>,
): Promise<UpdateLeadStatusResult> {
  const session = await requireSession();

  const parsed = consultingInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid input." };
  }

  try {
    await db
      .update(leads)
      .set({
        consultingStatus: parsed.data.consultingStatus,
        // A disposition is a decision, so it carries who made it and when.
        consultingStatusAt: new Date(),
        consultingStatusBy: session.user.email,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, parsed.data.id));

    revalidatePath("/admin/leads");
    revalidatePath(`/admin/leads/${parsed.data.id}`);
    return { ok: true };
  } catch (err) {
    console.error("updateConsultingLeadStatus failed", err);
    return { ok: false, error: "Couldn't update the disposition. Try again." };
  }
}
