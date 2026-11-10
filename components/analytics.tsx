/**
 * Privacy-friendly analytics. Renders the Plausible script tag only when
 * NEXT_PUBLIC_PLAUSIBLE_DOMAIN is set. Plausible doesn't use cookies and
 * doesn't collect PII, so it honors the /privacy promise of "no analytics
 * cookies, no behavioral tracking".
 *
 * To enable: drop NEXT_PUBLIC_PLAUSIBLE_DOMAIN=<your-domain> in Coolify
 * (e.g. "example.com") and redeploy. Optional
 * NEXT_PUBLIC_PLAUSIBLE_SCRIPT to point at a self-hosted or proxied
 * Plausible instance instead of plausible.io.
 *
 * ---------------------------------------------------------------------------
 * WHICH INTEGRATION, AND WHEN IT WAS CHECKED
 *
 * The standard Plausible script tag: `/js/script.js` carrying `data-domain`.
 * Checked 2026-08-20 against https://plausible.io/docs/script-update-guide
 * (the current script-update guide) and, because that page does not print the
 * snippet, against the served bytes of https://plausible.io/js/script.js
 * itself. The filename is NOT recalled from memory - the live file was read.
 *
 * What the served tracker (it self-reports `window.plausible.v = 36`) actually
 * does, which is what the CSP in next.config.ts is built against:
 *   - reads its site from `data-domain` on its own <script> element
 *     (`document.currentScript`), so the attribute is required;
 *   - POSTs events via `fetch()` to `new URL(script.src).origin + "/api/event"`,
 *     so the beacon origin is ALWAYS the script's own origin. That is why one
 *     parsed origin feeds both `script-src` and `connect-src`;
 *   - defines `window.plausible(...)` and drains anything queued on
 *     `window.plausible.q` before it loaded.
 *
 * ⛔ THE EXCLUSION CONTRACT IS RETIRED - AND IT WAS NEVER THE BOUNDARY.
 *
 * This file used to load `script.exclusions.js` and pass `data-exclude="/i/*"`.
 * Two things were wrong with that, and only one of them was the deprecation.
 *
 *   1. The update guide states plainly that the current script no longer
 *      supports `data-exclude` or `data-include`. Grepping the served bytes
 *      confirms it: the only `data-*` attributes the tracker reads are
 *      `data-domain` and `data-api`. The old attribute would be ignored in
 *      silence - no console warning, no failed request, just full pathnames
 *      shipping to a third party while the dashboard looked healthy.
 *
 *   2. The deeper defect: that mitigation asked the analytics VENDOR to
 *      remember not to log our tokenized URLs. A 256-bit invoice token in
 *      /i/<token> and a booking token in /b/<token> ARE the credential - the
 *      URL is the whole authentication. Keeping a credential out of somebody
 *      else's logs by trusting an attribute in somebody else's script build is
 *      not a boundary. It is a request. And `/b/*` was never even in the
 *      request, so the booking token was uncovered even in theory.
 *
 * The boundary is now mounting location: this component lives in
 * app/(marketing)/layout.tsx, so the markup is never emitted on /admin/*,
 * /i/* or /b/* at all. Nothing to honour, nothing to trust, nothing to
 * regress when a vendor ships a new script build.
 *
 * ---------------------------------------------------------------------------
 * NO EVENT HELPER IS EXPORTED FROM HERE, DELIBERATELY.
 *
 * This integration is a plain script tag; it needs no wrapper to install. Once
 * it loads, `window.plausible` is defined, and the existing typed helper in
 * components/network/tracked-external-link.tsx (`trackNetworkEvent`, fixed
 * enum props only, silent no-op when the global is absent) simply starts
 * working. Exporting a second global here would be a competing entry point
 * for the same queue, so this file installs the provider and stops there.
 */
import Script from "next/script";

/** Default upstream tracker. Confirmed served 2026-08-20 (see header). */
const DEFAULT_SCRIPT_SRC = "https://plausible.io/js/script.js";

/**
 * Resolve the script URL, ignoring an override that is not a parseable URL.
 *
 * next.config.ts parses the same env var to derive the CSP origins. If this
 * file were willing to render a src that next.config.ts refused to allow, the
 * result would be a script tag that the browser blocks - analytics dead, no
 * error anywhere an operator would look. Both sides apply the same rule and
 * fall back to the same default so the markup and the header cannot disagree.
 */
function resolveScriptSrc(): string {
  const override = process.env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT;
  if (!override) return DEFAULT_SCRIPT_SRC;

  try {
    const url = new URL(override);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error(`unsupported protocol ${url.protocol}`);
    }
    return url.toString();
  } catch {
    console.warn(
      "[analytics] NEXT_PUBLIC_PLAUSIBLE_SCRIPT is not a parseable http(s) URL; " +
        `ignoring it and using ${DEFAULT_SCRIPT_SRC}.`,
    );
    return DEFAULT_SCRIPT_SRC;
  }
}

export function Analytics() {
  const domain = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN;
  if (!domain) return null;

  return (
    <Script
      src={resolveScriptSrc()}
      data-domain={domain}
      strategy="afterInteractive"
      defer
    />
  );
}
