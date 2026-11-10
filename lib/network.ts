/**
 * The connected network: what it is allowed to be, in one place.
 *
 * WHY A LOCKED LIST NEXT TO A CMS
 *
 * The CMS owns the WORDS - relationship labels, summaries, price wording -
 * because those are business statements Alex has to be able to correct
 * without a deploy. It does not own the DESTINATIONS. A free-text URL field
 * that becomes an `href` on the homepage is an open redirect with a nice
 * editor on top, and a free-text key that becomes an analytics property is an
 * unbounded cardinality leak. So the five hosts and the five keys are code,
 * checked server-side on every write.
 *
 * Adding a sixth destination is a code change on purpose. That is the point.
 */

export const NETWORK_KEYS = [
  "partner-resort",
  "partner-homes",
  "partner-platform",
  "partner-network",
  "partner-builder",
  "partner-brokerage",
  "partner-community",
] as const;

export type NetworkKey = (typeof NETWORK_KEYS)[number];

/**
 * The exact host each key is allowed to link to.
 *
 * Compared host-only and case-insensitively, after URL parsing - never by
 * `startsWith` or `includes`, which `https://resort.example.com.evil.tld`
 * would both satisfy. `www.` is accepted as the same host and nothing else is:
 * a subdomain allowance would re-open what this closes.
 */
export const NETWORK_HOSTS: Record<NetworkKey, string> = {
  "partner-resort": "resort.example.com",
  "partner-homes": "homes.example.com",
  "partner-platform": "platform.example.com",
  "partner-network": "network.example.com",
  "partner-builder": "builder.example.com",
  // brokerage.example.com redirects to its www form. checkDestinationUrl accepts
  // `www.<host>` and nothing else, so the bare host is the right thing to lock.
  "partner-brokerage": "brokerage.example.com",
  "partner-community": "community.example.com",
};

/**
 * The destination's own name, in code.
 *
 * The CMS owns the marketing title; this is the short operational label used
 * where a database read is the wrong tool - the fire-and-forget lead notifier
 * (which runs after the response has gone, where a failed query means a lost
 * alert) and the admin lead badges. A name is a fact about that business, not
 * a claim about the relationship, so it is safe to hold here. Anything that
 * characterises the relationship stays in the CMS where it can be corrected.
 *
 * ⚠️ CORRECTED 2026-08-20. This also listed "an export column". There is no
 * lead export in this repo - see the note in lib/leads-display.ts.
 */
export const NETWORK_DISPLAY_NAMES: Record<NetworkKey, string> = {
  "partner-resort": "Example Resort Residences",
  "partner-homes": "Example Homes",
  "partner-platform": "Example Platform",
  "partner-network": "Example Network",
  "partner-builder": "Acme Construction",
  "partner-brokerage": "Example Realty",
  "partner-community": "Example Community",
};

export function isNetworkKey(value: unknown): value is NetworkKey {
  return (
    typeof value === "string" &&
    (NETWORK_KEYS as readonly string[]).includes(value)
  );
}

/**
 * Whether `url` is a link this site may publish for `key`.
 *
 * HTTPS only, no credentials, no port, exact host or its `www.` form. Returns
 * a reason rather than a boolean so the admin can say what is wrong instead of
 * "invalid".
 */
export function checkDestinationUrl(
  key: NetworkKey,
  url: string,
): { ok: true; normalized: string } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "That is not a URL." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "Destination links must be https." };
  }
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: "A destination link may not carry credentials.",
    };
  }
  if (parsed.port) {
    return { ok: false, reason: "A destination link may not name a port." };
  }
  const expected = NETWORK_HOSTS[key];
  const host = parsed.hostname.toLowerCase();
  if (host !== expected && host !== `www.${expected}`) {
    return {
      ok: false,
      reason: `${key} must link to ${expected}, not ${host}.`,
    };
  }
  // Drop the fragment: it is never meaningful on an outbound destination link
  // and it is a place to hide something that looks like a path.
  parsed.hash = "";
  return { ok: true, normalized: parsed.toString() };
}

// ---- Analytics vocabulary --------------------------------------------------
//
// Fixed enums, not CMS text. An event property sourced from an editable field
// is how a third party's dashboard ends up holding a sentence somebody typed.

export const NETWORK_PLACEMENTS = [
  "home_feature",
  "home_grid",
  "network_hub",
  "footer",
] as const;
export type NetworkPlacement = (typeof NETWORK_PLACEMENTS)[number];

export const NETWORK_CTA_TYPES = ["external", "ask_alex"] as const;
export type NetworkCtaType = (typeof NETWORK_CTA_TYPES)[number];

// ---- Public disclosure -----------------------------------------------------

/**
 * The relationship disclosure, shown in readable text on every network
 * surface. Approved wording; do not reword one surface. Plain hyphens.
 */
export const NETWORK_DISCLOSURE =
  "Linked destinations are separate businesses, platforms, brokerages, developments, or third-party websites. Their own terms, privacy practices, licenses, pricing, inventory, contracts, and controlling documents apply. A link or introduction does not guarantee availability, performance, financing, appreciation, returns, or acceptance.";
