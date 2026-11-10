import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Public-invoice link tokens, isolated so the security properties live in one
 * auditable file.
 *
 * WHY PLAINTEXT STORAGE
 * The token is not a user-chosen secret reused elsewhere, so the argument for
 * hashing a password does not transfer. Hashing would break the workflow the
 * admin needs most - re-copying and re-sending the same link to a client who
 * lost the email - while moving no threat boundary, because anyone with database
 * read already holds every field the token protects.
 *
 * WHAT IS BOUGHT INSTEAD
 *   - 256 bits of entropy, so the space is not enumerable at any rate.
 *   - Shape-gating BEFORE any query, so a prober cannot even generate DB load.
 *   - Rotation: one write invalidates every previously-sent link.
 *   - Revocation: setting the column NULL kills the page entirely, and voiding
 *     an invoice does exactly that.
 *   - An indistinguishable 404 for every failure mode - malformed, unknown,
 *     revoked, draft, void. A 403 would tell a prober the token space is real
 *     and that this particular value used to exist, which leaks that a client
 *     relationship exists.
 */

/** 32 bytes = 256 bits. */
export const PUBLIC_TOKEN_BYTES = 32;

/** base64url of 32 bytes is 43 chars with no padding. */
export const PUBLIC_TOKEN_LENGTH = 43;

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function mintPublicToken(): string {
  return randomBytes(PUBLIC_TOKEN_BYTES).toString("base64url");
}

/**
 * Cheap shape gate. Run this before touching the database so an oversized or
 * malformed path segment never becomes a query.
 */
export function isWellFormedToken(candidate: unknown): candidate is string {
  return typeof candidate === "string" && TOKEN_PATTERN.test(candidate);
}

/**
 * Constant-time equality. Against a 256-bit random value looked up through a
 * unique index this is close to theatre, but it is two lines and it makes the
 * property auditable rather than argued. `timingSafeEqual` throws on unequal
 * lengths, hence the explicit length check first.
 */
export function tokensMatch(stored: string, candidate: string): boolean {
  if (typeof stored !== "string" || typeof candidate !== "string") return false;
  const a = Buffer.from(stored, "utf8");
  const b = Buffer.from(candidate, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * The link that goes in the client's email. `/i/<token>` deliberately lives
 * OUTSIDE /admin: the root proxy matcher redirects every cookie-less /admin
 * request to the login screen, which would 302 every real recipient.
 */
export function publicInvoiceUrl(token: string, baseUrl?: string): string {
  const base = (
    baseUrl ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "https://example.com"
  ).replace(/\/+$/, "");
  return `${base}/i/${token}`;
}
