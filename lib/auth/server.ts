/**
 * Better Auth server instance.
 *
 * Iteration 1 placeholder. Iteration 2 wires the full drizzleAdapter +
 * email/password config and re-runs `npm run auth:generate` to refresh
 * `lib/db/schema/auth.ts`.
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

import { db } from "@/lib/db";
import * as schema from "@/lib/db/schema";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    // Single-admin Phase 1: lock public signup. To add another admin, flip
    // this to false, redeploy, sign them up via /api/auth/sign-up/email,
    // then flip back to true and redeploy.
    disableSignUp: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh once per day
    /**
     * ⛔ THE COOKIE CACHE IS OFF ON PURPOSE. Do not switch it back on without
     * reading this.
     *
     * It was `{ enabled: true, maxAge: 60 * 5 }`, commented "5 min optimistic
     * cache". AUTH-001 (REVIEW-NOTE) measured what that
     * actually bought: with **zero rows in the session table**, `/admin` still
     * served the protected page. `getSession()` answered from the signed
     * `better-auth.session_data` cookie and did no database read. Removing only
     * that cookie restored the redirect, which isolated the cause.
     *
     * It was never an outsider bypass - the cache cookie is signed and a forged
     * one is rejected. What it broke is REVOCATION: deleting a session,
     * removing a user, or responding to a suspected credential compromise left
     * access live for up to five minutes.
     *
     * Two immutable records (SEC 001 and 002) describe this layer as
     * "hard-verifies the session with a real database read". With the cache on,
     * that was not true. Turning it off is the cheaper of the two ways to stop
     * the code and the record disagreeing, and it is the one that makes the
     * stronger statement true rather than the weaker statement accurate.
     *
     * The cost is one indexed primary-key lookup per authenticated request, for
     * a two-person admin panel. That is nothing. The benefit is that revoking
     * access takes effect on the next request.
     */
    cookieCache: {
      enabled: false,
    },
  },
  trustedOrigins: [
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
