import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Optimistic auth gate on /admin/*.
 *
 * Reads the Better Auth session cookie without hitting the database. This
 * is fast enough to run on every request. The cookie's signature still
 * gets verified server-side inside any route that actually queries the
 * session, so a forged cookie can land on the page but can't read data.
 *
 * Next 16 renamed the `middleware` convention to `proxy`. The exported
 * function name must match the file convention.
 */
export function proxy(req: NextRequest) {
  const sessionCookie = getSessionCookie(req);

  if (!sessionCookie) {
    const url = req.nextUrl.clone();
    url.pathname = "/admin/login";
    /*
     * ⛔ NO `next` PARAMETER. It used to set one and NOTHING EVER READ IT
     * (AUTH-003, REVIEW-NOTE): the login page does an
     * unconditional `redirect("/admin")`, and there is no `callbackURL` or
     * `searchParams` read anywhere in the login path. It was a URL promising a
     * return trip that never happened.
     *
     * It is removed rather than left dead because the obvious way to "finish"
     * it - `redirect(searchParams.next)` - is an OPEN REDIRECT on the admin
     * login page, which is the single best place in this application to phish
     * the only account that can read every client's file.
     *
     * If the return-to-where-you-were behaviour is wanted later, it must:
     *   - reject anything that is not a path starting with a single "/"
     *     (so "//evil.example" and "https://evil.example" are both refused),
     *   - re-check it starts with "/admin/",
     *   - and be validated at the point of USE, not here.
     */
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Run on /admin and below, but never on the login page itself.
  matcher: ["/admin/((?!login).*)"],
};
