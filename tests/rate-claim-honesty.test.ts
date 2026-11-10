import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Regression guard for DEGRADED-002 (REVIEW-NOTE).
 *
 * The defect was NOT that the public pages read a constant instead of the
 * gateway - that is a known, recorded, open release item with its own
 * acceptance criteria on PR #3. The defect was that the admin UI told the
 * operator the opposite: "Saved. The site now shows the new rate." He then
 * quotes and bills the new number against a published offer of the old one,
 * having been told the change took effect.
 *
 * TWO-SIDED ON PURPOSE. It fails if the UI starts claiming the public pages are
 * wired, and it fails if the UI keeps disclaiming them after they actually get
 * wired. A one-sided guard becomes a lie in the other direction the day the
 * wiring lands - the same class of defect it exists to prevent.
 *
 * No shelling out: `git grep` exits non-zero on no-match and behaves
 * differently across the Windows dev box and the Linux runner. The first draft
 * of this file did shell out and broke on both counts.
 */

const FORM = "components/admin/settings-form.tsx";
const SETTINGS = "lib/queries/settings.ts";
/**
 * All three ways to reach the stored rate. `getHourlyRateCents` belongs here:
 * a public page importing it is just as "wired" as one importing the other two,
 * and leaving it out made the positive control below fail - which is how this
 * detector's blind spot was found rather than shipped.
 */
const GATEWAY = /\b(getPublishedRate|readPublishedRate|getHourlyRateCents)\b/;
/** A real consumer IMPORTS the symbol. A comment that names it does not. */
const IMPORTS_GATEWAY =
  /^\s*import[\s\S]{0,200}?\b(getPublishedRate|readPublishedRate|getHourlyRateCents)\b/m;

function read(p: string) {
  return readFileSync(p, "utf8");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(full)) out.push(full.replace(/\\/g, "/"));
  }
  return out;
}

const SOURCES = ["app", "components", "lib"].flatMap((d) => walk(d));

/** Non-admin modules that actually import the rate gateway. */
function publicConsumers(): string[] {
  return SOURCES.filter(
    (f) =>
      !f.includes("/admin") &&
      f !== "lib/queries/settings.ts" &&
      IMPORTS_GATEWAY.test(read(f)),
  );
}

describe("DEGRADED-002 the admin rate UI states what is actually true", () => {
  const wired = publicConsumers().length > 0;

  it("the success message matches reality", () => {
    const src = read(FORM);
    if (wired) {
      expect(
        src,
        `public pages now import the rate gateway (${publicConsumers().join(", ")}), so the disclaimer is stale`,
      ).not.toContain("not wired to it yet");
    } else {
      expect(
        src,
        "no public page imports the gateway, so the UI must not claim the site shows the new rate",
      ).not.toContain("The site now shows the new rate");
      expect(src).toContain("not wired to it yet");
    }
  });

  it("the field note does not claim /consulting/rates and the JSON-LD price", () => {
    if (wired) return;
    const src = read(FORM);
    expect(src).not.toContain("the JSON-LD price search");
    expect(src).not.toMatch(/This is the number on \/consulting\/rates/);
  });

  it("getPublishedRate's comment does not assert call sites it does not have", () => {
    if (wired) return;
    expect(read(SETTINGS)).not.toContain("THE ONE FUNCTION EVERY PUBLIC PAGE CALLS.");
  });

  it("the detector distinguishes an import from a mention", () => {
    // Verify-the-verifier. Everything above is meaningless if this cannot tell
    // the two apart, and the first draft could not.
    const sched = read("lib/queries/scheduling.ts");
    expect(GATEWAY.test(sched), "expected scheduling.ts to MENTION the gateway").toBe(true);
    expect(
      IMPORTS_GATEWAY.test(sched),
      "scheduling.ts only names it in prose and must not count as a consumer",
    ).toBe(false);

    // And it must find a genuine importer where one exists.
    const admin = SOURCES.filter((f) => f.includes("/admin") && IMPORTS_GATEWAY.test(read(f)));
    expect(admin.length, "no admin module imports the gateway - detector is blind").toBeGreaterThan(0);
  });
});
