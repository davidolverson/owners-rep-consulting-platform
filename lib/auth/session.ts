import { cache } from "react";
import { headers } from "next/headers";

import { auth } from "./server";

/**
 * Fetch the current session from React Server Components. Memoized
 * per-request via `cache()` so multiple components on the same page
 * resolve to one DB hit.
 */
export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

export async function requireSession() {
  const session = await getSession();
  if (!session) throw new Error("Unauthorized");
  return session;
}
