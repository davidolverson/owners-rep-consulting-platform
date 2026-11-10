import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { commercialAuthority } from "@/lib/db/schema/content";

import { requireSession } from "./session";

/**
 * Commercial authorization: may this account change a published price?
 *
 * THE DISTINCTION THIS DRAWS
 * requireSession() answers "is somebody logged in". That was the only gate on
 * the published rate, which meant every admin account had identical commercial
 * power. This site has two, and they are not interchangeable: Alex owns the
 * business and its rate; the owner runs the platform and cannot approve a
 * commercial term on Alex's behalf. Authentication was standing in for
 * authorization, and the two are not the same question.
 *
 * DELIBERATELY SMALL
 * One table, one boolean question, one call site. No roles, no permission
 * strings, no hierarchy, no inheritance, and no UI for granting authority to
 * yourself - a grant is a migration or a deliberate INSERT. If a second kind
 * of authority is ever needed, that is the moment to generalise, not now.
 *
 * FAILURE IS DENIAL
 * If the grant table cannot be read, nobody is authorized. A price change is
 * exactly the wrong thing to let through on the grounds that the database was
 * having a bad moment.
 */

export type CommercialAuthorityCheck =
  | { authorized: true; userId: string; userEmail: string }
  | { authorized: false; reason: "unauthenticated" | "not-granted" | "unreadable" };

export async function hasCommercialAuthority(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: commercialAuthority.userId })
    .from(commercialAuthority)
    .where(eq(commercialAuthority.userId, userId))
    .limit(1);
  return row !== undefined;
}

/**
 * The gate a commercial write calls first.
 *
 * Returns a result rather than throwing, because the caller is a server action
 * rendering a message to a person: "you are signed in, but this is not yours to
 * change" is a useful thing to say, and an unhandled exception is not.
 */
export async function checkCommercialAuthority(): Promise<CommercialAuthorityCheck> {
  let session: Awaited<ReturnType<typeof requireSession>>;
  try {
    session = await requireSession();
  } catch {
    return { authorized: false, reason: "unauthenticated" };
  }

  try {
    if (!(await hasCommercialAuthority(session.user.id))) {
      return { authorized: false, reason: "not-granted" };
    }
  } catch (err) {
    console.error("[checkCommercialAuthority] grant lookup failed", err);
    return { authorized: false, reason: "unreadable" };
  }

  return {
    authorized: true,
    userId: session.user.id,
    userEmail: session.user.email,
  };
}

/** What to tell the person in front of the screen. */
export function commercialAuthorityMessage(
  reason: Exclude<CommercialAuthorityCheck, { authorized: true }>["reason"],
): string {
  switch (reason) {
    case "unauthenticated":
      // The session lookup needs the same database the rest of this does, so
      // an outage arrives here looking exactly like a signed-out visitor.
      // Saying only "sign in" sends an operator round a login loop during an
      // incident; naming the other possibility costs nothing and fails closed
      // either way.
      return "Sign in to change this. If you are already signed in, the service could not be reached - nothing was changed.";
    case "not-granted":
      return "This account cannot change published business terms. The published rate is the Business Owner's to set.";
    case "unreadable":
      return "Couldn't confirm who is allowed to change this, so nothing was changed. Try again.";
  }
}
