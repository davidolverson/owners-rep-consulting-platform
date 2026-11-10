import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Coolify Docker build: produce a minimal Node server bundle in .next/standalone.
  output: "standalone",

  // Better Auth is a server-only package; treat it as external so Next doesn't try to bundle it.
  serverExternalPackages: ["better-auth", "postgres"],

  /**
   * Stop advertising the framework. Measured on the built server 2026-08-12:
   * every response carried `X-Powered-By: Next.js`.
   *
   * This is not a vulnerability and it is not a substitute for patching - it
   * removes one free hint that tells a scanner which CVE list to try first.
   * Cheap, and it costs nothing at runtime.
   */
  poweredByHeader: false,

  // Don't ship the dev experience indicator in production iframes.
  devIndicators: {
    position: "bottom-right",
  },

  // Tighten image config later if we self-host or use a CDN.
  images: {
    remotePatterns: [],
  },

  experimental: {
    // Intake photos are downscaled client-side (~500KB each, base64-encoded);
    // up to 8 of them ride along the submitLead server action. Default cap is
    // 1MB, so lift it with headroom.
    serverActions: {
      bodySizeLimit: "12mb",
    },
  },

  async headers() {
    return [{ source: "/:path*", headers: securityHeaders() }];
  },
};

/**
 * Security response headers. Fixes SEC-001 (REVIEW-NOTE),
 * which found the application was sending none at all.
 *
 * Built from what this application actually loads, not pasted from a template.
 * The inventory that produced it:
 *
 *   scripts  - Next's own bundles and inline bootstrap. Nothing third-party:
 *              no analytics, no tag manager, no widget.
 *   styles   - Tailwind, compiled and self-hosted. Next also emits inline
 *              <style> during streaming.
 *   fonts    - next/font, which SELF-HOSTS. There is no fonts.googleapis.com
 *              request to allow, which is why font-src needs no remote origin.
 *   images   - our own /public and /api/media, plus data: and blob: because
 *              lib/image-downscale.ts renders to a canvas and previews the
 *              result before upload. `images.remotePatterns` is empty, so there
 *              is genuinely no external image origin.
 *   fetch    - same-origin server actions only. Resend is called server-side and
 *              never from the browser.
 *   links    - the invoice pay link points off-site, but that is navigation, not
 *              a subresource, so it needs no CSP allowance.
 *
 * ⚠️ ONE ENTRY ABOVE IS NOW CONDITIONALLY FALSE: "scripts - nothing
 * third-party". That held while components/analytics.tsx was inert. When
 * NEXT_PUBLIC_PLAUSIBLE_DOMAIN is set there IS a third-party script, and
 * without an allowance the policy below blocked BOTH the script and its
 * `fetch()` beacon - so enabling analytics in production would have collected
 * nothing while every dashboard reported green. plausibleOrigins() below is
 * the narrow, opt-in exception. With the env var unset the policy is byte-for
 * -byte what it was.
 */

/** Default upstream tracker. Kept in step with components/analytics.tsx. */
const PLAUSIBLE_DEFAULT_SCRIPT = "https://plausible.io/js/script.js";

/**
 * The exact origins the analytics tracker needs, or null when analytics is off.
 *
 * ⛔ AN ENV VAR IS UNTRUSTED INPUT, AND A HEADER BUILT BY CONCATENATION IS AN
 * INJECTION SURFACE. `NEXT_PUBLIC_PLAUSIBLE_SCRIPT` is operator-supplied text
 * from the Coolify panel. Interpolating it raw into the CSP would let a value
 * containing a space, a semicolon or a newline append or replace directives -
 * a `; script-src *` pasted into a deploy panel would silently disarm the
 * whole policy. So it is never used as a string: it is parsed with `new URL()`
 * and only the structured `.origin` (scheme + host + port, no path, no query,
 * no separators) is ever emitted.
 *
 * An unparseable value is ignored with a warning rather than trusted, and we
 * fall back to the documented plausible.io default - which is exactly what
 * components/analytics.tsx renders in the same case. The two must agree: a
 * header that allows an origin the markup does not load is useless, and markup
 * that loads an origin the header does not allow is a blocked script with no
 * visible error.
 *
 * Only ONE origin is returned for both directives, and that is not a
 * shortcut - the tracker derives its event endpoint from its own script src
 * (`new URL(script.src).origin + "/api/event"`, read from the served file
 * 2026-08-20), so the beacon origin is the script origin by construction. A
 * proxied instance moves both together.
 *
 * ⚠️ DEPLOY HAZARD: these two env vars are read in TWO different phases.
 * components/analytics.tsx is client-facing, so `NEXT_PUBLIC_*` is inlined at
 * BUILD time; this function runs on the server when `headers()` is evaluated,
 * so it reads the RUNTIME environment. Setting the vars in Coolify feeds both
 * and they agree. Setting them in only one phase does not fail loudly - it
 * produces either a script tag with no matching allowance (blocked, no data)
 * or an allowance for a script that was never baked in (no data, no error).
 * Change them in one place and rebuild; do not patch the runtime env alone.
 */
function plausibleOrigins(): { script: string; connect: string } | null {
  if (!process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN) return null;

  const override = process.env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT;
  const source = override || PLAUSIBLE_DEFAULT_SCRIPT;

  try {
    const url = new URL(source);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error(`unsupported protocol ${url.protocol}`);
    }
    return { script: url.origin, connect: url.origin };
  } catch {
    console.warn(
      "[csp] NEXT_PUBLIC_PLAUSIBLE_SCRIPT is not a parseable http(s) URL; " +
        `ignoring it and allowing ${PLAUSIBLE_DEFAULT_SCRIPT} instead.`,
    );
    const fallback = new URL(PLAUSIBLE_DEFAULT_SCRIPT).origin;
    return { script: fallback, connect: fallback };
  }
}

function securityHeaders() {
  const isDev = process.env.NODE_ENV !== "production";

  // null when analytics is off, which keeps every directive below unchanged.
  const plausible = plausibleOrigins();
  const scriptExtra = plausible ? ` ${plausible.script}` : "";
  const connectExtra = plausible ? ` ${plausible.connect}` : "";

  const csp = [
    "default-src 'self'",

    // 'unsafe-inline' is required and is the one genuinely weak directive here.
    // Next's App Router injects inline bootstrap and flight-data scripts on
    // every response. Removing it needs per-request nonces, which means
    // generating a nonce in proxy.ts and threading it through - a static config
    // like this one cannot express it. Documented rather than silently accepted.
    // 'unsafe-eval' is DEV ONLY: the dev server's HMR needs it, production does
    // not, and the ternary is what keeps it out of the deployed policy.
    // `scriptExtra` is "" unless analytics is configured; 'unsafe-eval' stays
    // dev-only either way - an analytics opt-in must not widen production.
    isDev
      ? `script-src 'self' 'unsafe-inline' 'unsafe-eval'${scriptExtra}`
      : `script-src 'self' 'unsafe-inline'${scriptExtra}`,

    // Same constraint, lower stakes: styles cannot execute.
    "style-src 'self' 'unsafe-inline'",

    "img-src 'self' data: blob:",
    "font-src 'self' data:",

    // Dev needs the HMR websocket. Production talks to nothing but itself -
    // plus, when analytics is configured, the one origin the tracker POSTs its
    // event beacon to. `connectExtra` is "" otherwise.
    isDev
      ? `connect-src 'self' ws: wss:${connectExtra}`
      : `connect-src 'self'${connectExtra}`,

    // No <object>/<embed>, and no plugin content of any kind.
    "object-src 'none'",

    // The clickjacking control. X-Frame-Options below is the fallback for
    // anything that does not honour frame-ancestors.
    "frame-ancestors 'none'",

    // Stops an injected <base> from repointing every relative URL, and stops a
    // form from being retargeted at an attacker's collector - which matters most
    // on the admin forms and the lead intake.
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  return [
    {
      key: "Content-Security-Policy",
      value: csp,
    },
    /**
     * HSTS. Measured absent on the live site 2026-08-12 - no
     * `Strict-Transport-Security` on the apex OR on www - which the readiness
     * record had carried as "unverified at the edge". It is now verified, and
     * it was missing.
     *
     * `https://example.com` currently 302s to https, and that
     * redirect IS the exposure: the first request of a session still goes out
     * in clear text and can be stripped. HSTS is what removes it.
     *
     * ⚠️ TWO STRONGER OPTIONS ARE DELIBERATELY NOT TAKEN, because both are
     * commitments that are hard or impossible to walk back and neither is
     * engineering's to make alone:
     *
     *   includeSubDomains - would force https on EVERY subdomain of this zone,
     *     including any that does not exist yet or is served over http by
     *     something else. The subdomain list was not enumerated, so this is not
     *     asserted on their behalf. `www` was checked and does serve https.
     *
     *   preload - submits the domain to a list baked into browser binaries.
     *     Removal takes months and reaches users only as they update. That is a
     *     Business Owner decision, not a header change.
     *
     * Set here rather than at Cloudflare so it ships with the application and
     * is visible in this file. If it is later also enabled at the edge, the two
     * must not disagree on max-age.
     */
    {
      key: "Strict-Transport-Security",
      value: "max-age=31536000",
    },
    {
      // The header that closes the gap this finding was really about: three
      // routes serve user-supplied bytes from our own origin. Uploads are now
      // magic-byte verified on write (lib/upload-signature.ts), so the declared
      // type is true - this makes the browser honour it rather than guess.
      key: "X-Content-Type-Options",
      value: "nosniff",
    },
    {
      key: "X-Frame-Options",
      value: "DENY",
    },
    {
      // Send an origin cross-site and nothing at all on a downgrade. The public
      // invoice page sets its own stricter `no-referrer` in page metadata,
      // because its URL IS the credential and must never leave in a header.
      key: "Referrer-Policy",
      value: "strict-origin-when-cross-origin",
    },
    {
      // This application asks for none of these. Denying them means an injected
      // script cannot ask either.
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    },
  ];
}

export default nextConfig;
