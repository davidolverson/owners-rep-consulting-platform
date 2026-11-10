/**
 * Where an inbound submission came from, as one compact string.
 *
 * EXTRACTED SO THE TWO FORMS CANNOT DRIFT. The quote/consulting lead form and
 * the booking form both need this, and lib/leads-display.ts formats the result
 * on six admin surfaces. A second hand-rolled copy would eventually disagree
 * about the `ref:` prefix or the 160-character cap, and the failure mode is
 * silent: attribution that looks fine and is wrong.
 *
 * Priority, highest first:
 *   1. an explicit ?ref tag   - /for-realtors links carry ?ref=realtor
 *   2. UTM parameters
 *   3. an off-site referrer host
 *   4. the caller's default   - the page says what it is
 *   5. direct                 - empty string
 *
 * Browser-only inputs are read defensively so this is safe to call during SSR.
 */

/** Matches the varchar(120)/varchar(160) columns this feeds. */
const MAX_SOURCE_LENGTH = 120;

export function deriveSource(
  params: URLSearchParams,
  defaultSource?: string,
): string {
  const ref = params.get("ref");
  if (ref) return `ref:${ref}`.slice(0, MAX_SOURCE_LENGTH);

  const utmSource = params.get("utm_source");
  if (utmSource) {
    const parts = [utmSource, params.get("utm_medium"), params.get("utm_campaign")]
      .filter(Boolean)
      .join("/");
    return `utm:${parts}`.slice(0, MAX_SOURCE_LENGTH);
  }

  if (typeof document !== "undefined" && document.referrer) {
    try {
      const u = new URL(document.referrer);
      if (u.hostname && u.hostname !== window.location.hostname) {
        return `referrer:${u.hostname}`.slice(0, MAX_SOURCE_LENGTH);
      }
    } catch {
      // Malformed referrer. Treat as direct rather than storing garbage.
    }
  }

  return defaultSource ? defaultSource.slice(0, MAX_SOURCE_LENGTH) : "";
}
