"use server";

import { revalidatePath } from "next/cache";

import {
  checkCommercialAuthority,
  commercialAuthorityMessage,
} from "@/lib/auth/authority";
import { applyRateChange } from "@/lib/rate-change";
import { settingsInputSchema } from "@/lib/validators/settings";

export type SettingsActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

/**
 * ⛔ THESE CALLS CANNOT CHANGE THE PUBLISHED RATE TODAY, AND THE COMMENT THAT
 * USED TO SIT HERE SAID OTHERWISE.
 *
 * It read: "Every page that states the rate is force-dynamic, so there is no
 * cached HTML to bust". Measured 2026-08-12, both halves are false:
 *
 *   - `/consulting`, `/consulting/rates` and `/consulting/inquiry` are NOT
 *     force-dynamic. They are prerendered.
 *   - More to the point, **not one of these pages reads the rate from the
 *     database at all.** Every public rate claim is a compile-time constant out
 *     of lib/consulting-terms.ts, so re-rendering them reproduces the same
 *     number. That is DEGRADED-002, a known open release item, and the admin
 *     settings form says so honestly to the operator.
 *
 * So this list is not "belt-and-braces" - it is currently inert with respect to
 * the rate, and reading it as a mechanism is how somebody concludes the public
 * pages follow the panel when they do not.
 *
 * It is kept, rather than deleted, because it becomes the mechanism the moment
 * the public pages are wired to `getPublishedRate()`, and deleting it would
 * make that change silently incomplete. `tests/rate-revalidation-honesty.test.ts`
 * holds the two apart: any page here that starts reading the rate from the
 * database must also be force-dynamic.
 */
function revalidateRateSurfaces() {
  revalidatePath("/");
  revalidatePath("/about");
  revalidatePath("/consulting");
  revalidatePath("/consulting/rates");
  revalidatePath("/consulting/consultation");
  revalidatePath("/consulting/coaching");
  revalidatePath("/consulting/project-management");
  revalidatePath("/consulting/inquiry");
  revalidatePath("/consulting/schedule");
  revalidatePath("/admin");
  revalidatePath("/admin/settings");
}

/**
 * Change the published hourly rate.
 *
 * FIVE THINGS HAVE TO HOLD, AND THEY HOLD TOGETHER
 *  1. Authenticated AND authorized. A session proves somebody signed in; it
 *     does not prove the rate is theirs to set. Both admins on this site would
 *     otherwise have identical commercial power, and only one of them owns the
 *     business. checkCommercialAuthority() runs before anything is touched.
 *  2. Validated. settingsInputSchema parses dollars to integer cents, refuses a
 *     third decimal rather than rounding it, and bounds the value.
 *  3. SERIALIZED. Two concurrent changes both read the same prior value and
 *     both record it as the value they replaced, so one audit row claims to
 *     have replaced a rate that was already gone. The transaction takes an
 *     advisory lock BEFORE reading, which makes read-then-write atomic against
 *     other rate changes. A process-level mutex would not survive two
 *     containers, which is what production actually runs.
 *  4. Persisted and attributed IN ONE TRANSACTION. The new value and the record
 *     of who set it, what it was, and when it took effect either both land or
 *     neither does. A rate that moved with no audit row is a silent price
 *     change; an audit row for a write that rolled back is a false one.
 *  5. Effective on success only. On any failure the previous value is still the
 *     one controlling public pricing and new engagements, and the catch below
 *     deliberately does NOT revalidate - re-rendering pages after a failed
 *     write would only redraw the old number as if something had happened.
 */
export async function updateHourlyRate(
  input: unknown,
): Promise<SettingsActionResult> {
  const authority = await checkCommercialAuthority();
  if (!authority.authorized) {
    return { ok: false, error: commercialAuthorityMessage(authority.reason) };
  }

  const parsed = settingsInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "Please fix the highlighted field.", fieldErrors };
  }

  const newValueCents = parsed.data.hourlyRate;

  try {
    await applyRateChange(newValueCents, {
      userId: authority.userId,
      userEmail: authority.userEmail,
    });

    revalidateRateSurfaces();
    return { ok: true };
  } catch (err) {
    console.error("updateHourlyRate failed", err);
    return { ok: false, error: "Couldn't save. Nothing changed. Try again." };
  }
}
