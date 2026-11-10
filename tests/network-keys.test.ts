import { describe, expect, it } from "vitest";

import {
  checkDestinationUrl,
  isNetworkKey,
  NETWORK_DISPLAY_NAMES,
  NETWORK_HOSTS,
  NETWORK_KEYS,
  type NetworkKey,
} from "@/lib/network";

/**
 * THE LOCKED DESTINATION LIST, AND THE HOST CHECK THAT MAKES IT MEAN SOMETHING.
 *
 * `lib/network.ts` exists because a free-text URL field that becomes an `href`
 * on the homepage is an open redirect with a nice editor on top. The list is
 * only worth anything if the CHECK behind it cannot be talked around, so the
 * bulk of this file is the two attack shapes a naive implementation waves
 * through:
 *
 *   https://resort.example.com.evil.tld   - a `startsWith` passes it
 *   https://evil.tld/resort.example.com   - an `includes` passes it
 *
 * Both are real registrable domains an attacker can own, and both would render
 * as the Example Resort card's primary button. The positive control below proves those
 * two strings really do satisfy the naive checks, so this file fails loudly the
 * day somebody "simplifies" checkDestinationUrl into one of them - rather than
 * asserting a rejection that was never in doubt.
 */

const KEY_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe("the locked key list", () => {
  it("has the seven keys it is supposed to have", () => {
    // The anchor for the whole file. Every table check below iterates
    // NETWORK_KEYS, and an empty list satisfies all of them silently.
    //
    // The number is asserted, not derived, on purpose: adding a destination is
    // a deliberate code change (lib/network.ts locks the keys and the hosts),
    // so this failing is the intended prompt to check that the new key also
    // got a host, a display name, a seed entry, a footer row and a map row.
    // 5 -> 7 on 2026-08-20: partner-brokerage, partner-community.
    expect(NETWORK_KEYS).toHaveLength(7);
  });

  it("holds no duplicate", () => {
    expect(new Set(NETWORK_KEYS).size).toBe(NETWORK_KEYS.length);
  });

  it("uses lowercase-hyphenated keys only", () => {
    // The key is a stored column value, a query-string value and an analytics
    // property. Anything that needs escaping in one of those three is a key
    // that reads differently depending on where it is being looked at.
    const wrong = NETWORK_KEYS.filter((k) => !KEY_SHAPE.test(k));
    expect(wrong, "a key is not lowercase-hyphenated").toEqual([]);
  });
});

describe("the key-indexed tables agree with the key list", () => {
  /**
   * Compared BOTH directions, deliberately. A MISSING host is a card whose
   * link cannot be validated at all; an EXTRA host is a destination the code
   * believes in that no key can reach, which is how a rename lands on one side
   * only. The same argument applies to the display names, which are read by
   * the lead notifier where a database read is the wrong tool.
   */
  const tables: [string, Record<string, string>][] = [
    ["NETWORK_HOSTS", NETWORK_HOSTS],
    ["NETWORK_DISPLAY_NAMES", NETWORK_DISPLAY_NAMES],
  ];

  it.each(tables)("%s has an entry for every key", (name, table) => {
    const missing = NETWORK_KEYS.filter((k) => !(k in table));
    expect(missing, `${name} is missing a key`).toEqual([]);
  });

  it.each(tables)("%s has no entry that is not a key", (name, table) => {
    const extra = Object.keys(table).filter(
      (k) => !(NETWORK_KEYS as readonly string[]).includes(k),
    );
    expect(extra, `${name} names a destination no key can reach`).toEqual([]);
  });

  it.each(tables)("%s has no blank value", (name, table) => {
    const blank = Object.entries(table)
      .filter(([, v]) => !v || !v.trim())
      .map(([k]) => k);
    expect(blank, `${name} holds an empty value`).toEqual([]);
  });

  it("every host is a bare hostname, not a URL and not a wildcard", () => {
    // checkDestinationUrl compares `parsed.hostname` against these strings. A
    // scheme, a path, a port or a leading dot here would make every comparison
    // fail closed and silently un-publish a destination - or, worse, a leading
    // dot invites somebody to reintroduce suffix matching.
    const wrong = Object.entries(NETWORK_HOSTS)
      .filter(([, host]) => !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])$/.test(host))
      .map(([k]) => k);
    expect(wrong, "a host is not a bare lowercase hostname").toEqual([]);
  });
});

describe("isNetworkKey", () => {
  it("accepts every real key", () => {
    const rejected = NETWORK_KEYS.filter((k) => !isNetworkKey(k));
    expect(rejected, "a real key was rejected").toEqual([]);
  });

  it("is an exact match, not a shape check", () => {
    for (const value of [
      "example-resort",
      "partner-resort ",
      "PARTNER-RESORT",
      "partner-resort-x",
      "",
      null,
      undefined,
      42,
      { key: "partner-resort" },
    ]) {
      expect(isNetworkKey(value), `${String(value)} was accepted`).toBe(false);
    }
  });
});

describe("checkDestinationUrl", () => {
  const entries = NETWORK_KEYS.map(
    (key) => [key, NETWORK_HOSTS[key]] as [NetworkKey, string],
  );

  it.each(entries)("%s accepts its own host", (key, host) => {
    // The positive case, first. Every rejection below is only meaningful if
    // the acceptance actually works - a checker that rejects everything would
    // otherwise pass this entire describe block.
    const result = checkDestinationUrl(key, `https://${host}/`);
    expect(result.ok, `https://${host}/ was rejected for ${key}`).toBe(true);
  });

  it.each(entries)("%s accepts the www. form of its own host", (key, host) => {
    const result = checkDestinationUrl(key, `https://www.${host}/residences`);
    expect(result.ok, `www.${host} was rejected for ${key}`).toBe(true);
  });

  it.each(entries)("%s accepts a path and a query on its own host", (key, host) => {
    const result = checkDestinationUrl(
      key,
      `https://${host}/residences?utm_source=acme`,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.normalized).toContain("utm_source=acme");
    }
  });

  /**
   * The rejections. Each row is a real way a bad destination arrives: an
   * editor pasting an http link, a copied URL that still carries basic-auth
   * credentials, a staging link with a port, a plain mistake, and the two
   * lookalike hosts an attacker registers on purpose.
   */
  const rejected: [string, string][] = [
    ["http, because a downgraded link leaks the referrer", "http://resort.example.com/"],
    ["credentials in the URL", "https://user:secret@resort.example.com/"],
    ["a port", "https://resort.example.com:8443/"],
    ["a different destination's host", "https://homes.example.com/"],
    ["an unrelated host", "https://example.com/"],
    // THE TWO THAT MATTER. Both contain the expected host as a substring.
    ["a suffix-attached lookalike host", "https://resort.example.com.evil.tld"],
    ["the host smuggled into the path", "https://evil.tld/resort.example.com"],
    // A subdomain is NOT the same host. Allowing one re-opens what the exact
    // comparison closes, because subdomain control is frequently delegated.
    ["a subdomain of the expected host", "https://booking.resort.example.com/"],
    ["not a URL at all", "resort.example.com"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a data: URL", "data:text/html,<h1>hi</h1>"],
  ];

  it.each(rejected)("rejects %s", (_label, url) => {
    const result = checkDestinationUrl("partner-resort", url);
    expect(result.ok, `${url} was published as a Example Resort destination`).toBe(
      false,
    );
    if (!result.ok) {
      // A reason, not "invalid": the admin has to be able to fix it. An empty
      // reason renders as a blank field error, which is a dead button.
      expect(result.reason.trim().length).toBeGreaterThan(0);
    }
  });

  it("the two lookalikes really would pass a substring check", () => {
    /**
     * VERIFY THE VERIFIER.
     *
     * The two assertions above are only interesting if those strings are
     * genuinely dangerous. This pins that: both satisfy the naive checks the
     * doc comment on NETWORK_HOSTS warns against, so if someone ever replaces
     * the URL parse with `startsWith`/`includes`, the rejections above stop
     * being free and start failing.
     */
    const host = NETWORK_HOSTS["partner-resort"];
    const suffixAttack = "https://resort.example.com.evil.tld";
    const pathAttack = "https://evil.tld/resort.example.com";

    expect(
      suffixAttack.startsWith(`https://${host}`),
      "the suffix lookalike no longer defeats a startsWith check",
    ).toBe(true);
    expect(
      pathAttack.includes(host),
      "the path lookalike no longer defeats an includes check",
    ).toBe(true);
  });

  it("drops the fragment from the normalised link", () => {
    // A fragment is never meaningful on an outbound destination link and it is
    // a place to hide something that reads like a path.
    const result = checkDestinationUrl(
      "partner-homes",
      "https://homes.example.com/lots#/login?next=https://evil.tld",
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.normalized).not.toContain("#");
      expect(result.normalized).not.toContain("evil.tld");
    }
  });

  it("keeps the fragment case honest: a fragment-free link is unchanged", () => {
    // The branch that DIFFERS. Without this, a normaliser that truncated at the
    // first "/" would still satisfy the assertion above.
    const result = checkDestinationUrl(
      "partner-homes",
      "https://homes.example.com/lots/riverbend",
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.normalized).toBe("https://homes.example.com/lots/riverbend");
    }
  });

  it("compares the host case-insensitively", () => {
    const result = checkDestinationUrl(
      "partner-platform",
      "https://PLATFORM.EXAMPLE.COM/how-it-works",
    );
    expect(result.ok, "an uppercased host was rejected").toBe(true);
  });
});
