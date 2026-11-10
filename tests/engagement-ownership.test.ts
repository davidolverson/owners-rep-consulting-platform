import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Guards SEC-003 (REVIEW-NOTE).
 *
 * The "this engagement belongs to this client" rule was written inline at four
 * call sites and enforced at two: both `generateMetadata` functions on the
 * engagement routes fetched by engagement id alone and returned the title,
 * while only the page bodies checked the parent.
 *
 * The finding was originally recorded against ONE file. It was two. That is the
 * recurring shape in this repository - matching the instance found instead of
 * the family it belongs to - so this guard asserts the RULE across every route
 * that takes both ids, rather than asserting the two lines that were fixed.
 *
 * DB-free by design so CI runs it with no Postgres service.
 */

const REPO_ROOT = join(__dirname, "..");

/**
 * Strip block and line comments before any negative assertion.
 *
 * This repository has already been caught by a guard that tripped on its own
 * explanatory comments, which teaches the next person to delete the
 * explanation. The comments below deliberately mention `getEngagement(`.
 */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

/** Every route whose path carries BOTH a client id and an engagement id. */
const TWO_ID_ROUTES = [
  join(
    "app",
    "admin",
    "(protected)",
    "clients",
    "[id]",
    "engagements",
    "[engagementId]",
    "page.tsx",
  ),
  join(
    "app",
    "admin",
    "(protected)",
    "clients",
    "[id]",
    "engagements",
    "[engagementId]",
    "edit",
    "page.tsx",
  ),
];

describe("engagement ownership is one predicate, enforced everywhere", () => {
  it("finds the routes it is supposed to be guarding", () => {
    // Anchor first: a moved or renamed route must fail loudly rather than let
    // this suite pass over an empty set.
    expect(TWO_ID_ROUTES.length).toBe(2);
    for (const route of TWO_ID_ROUTES) {
      const source = readFileSync(join(REPO_ROOT, route), "utf8");
      expect(source, `${route} is missing`).toContain("generateMetadata");
      expect(source, `${route} should take both ids`).toContain("engagementId");
    }
  });

  it.each(TWO_ID_ROUTES)(
    "%s never calls the unscoped getEngagement()",
    (route) => {
      const source = code(readFileSync(join(REPO_ROOT, route), "utf8"));

      // The scoped helper's name contains the unscoped one, so match a call to
      // `getEngagement(` that is NOT `getEngagementForClient(`.
      const unscopedCalls = source.match(/\bgetEngagement\s*\(/g) ?? [];
      expect(
        unscopedCalls,
        `${route} calls getEngagement() without the client scope`,
      ).toEqual([]);

      expect(source).toContain("getEngagementForClient(");
    },
  );

  it.each(TWO_ID_ROUTES)(
    "%s passes the client id into the ownership predicate in generateMetadata",
    (route) => {
      const source = code(readFileSync(join(REPO_ROOT, route), "utf8"));

      // Isolate generateMetadata. Asserting file-wide would pass because the
      // page body also calls the helper - the exact vacuous-pass shape this
      // repository has already shipped once, where a must-still-say-X check was
      // scoped to the whole file instead of to where the claim lives.
      const start = source.indexOf("generateMetadata");
      expect(start, `${route} has no generateMetadata`).toBeGreaterThan(-1);
      const body = source.slice(start, source.indexOf("export default", start));

      expect(body).toContain("getEngagementForClient(");
      // It must destructure the client id, not only the engagement id.
      expect(
        /const\s*\{[^}]*\bid\b[^}]*\}\s*=\s*await\s+params/.test(body),
        `${route} generateMetadata does not read the client id from params`,
      ).toBe(true);
    },
  );

  it("the predicate itself filters on both ids in SQL", () => {
    const source = code(
      readFileSync(join(REPO_ROOT, "lib", "queries", "engagements.ts"), "utf8"),
    );

    const start = source.indexOf("export async function getEngagementForClient");
    expect(start, "getEngagementForClient is missing").toBeGreaterThan(-1);
    const body = source.slice(start, start + 900);

    // Both predicates must be in the WHERE clause. Fetching by engagement id and
    // comparing clientId afterwards is what the call sites used to do, and it is
    // what allowed one of them to skip the comparison.
    expect(body).toContain("eq(engagements.id, engagementId)");
    expect(body).toContain("eq(engagements.clientId, clientId)");
    expect(body).toContain("and(");
  });
});
