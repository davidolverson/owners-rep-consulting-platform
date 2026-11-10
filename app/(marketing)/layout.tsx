import { Analytics } from "@/components/analytics";
import { MobileStickyCta } from "@/components/marketing/mobile-sticky-cta";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-brand-red focus:text-primary-foreground focus:px-4 focus:py-2 focus:mono-label"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
      {/* Mobile sticky CTA covers ~64px; reserve space so footer stays visible */}
      <div aria-hidden className="h-20 sm:hidden" />
      <MobileStickyCta />

      {/*
        ⛔ ANALYTICS IS MOUNTED HERE, NOT IN THE ROOT LAYOUT. THIS IS THE
        PRIVACY BOUNDARY - MOVING IT UP A LEVEL REOPENS A CREDENTIAL LEAK.

        The root layout wraps EVERY route. Mounting the tracker there put the
        Plausible script on three route trees that are outside this group and
        must never be measured:

          /admin/*    the operator's authenticated console - client names,
                      invoice ids and lead ids are all in the pathname
          /i/<token>  the tokenized client invoice page
          /b/<token>  the tokenized booking page

        On the last two the URL IS the credential. The script reports the full
        pathname, so a root mount handed a 256-bit token to a third party's
        logs on the client's very first visit, and /i/ already sets
        `no-referrer` in its metadata precisely because its URL must not leave
        in a header - a header it controls, unlike an analytics beacon.

        The previous mitigation asked the vendor not to log those paths
        (`script.exclusions.js` + `data-exclude="/i/*"`). That is exclusion by
        somebody else's script build: it omitted /b/* entirely, and the
        attribute is no longer read at all by the current tracker, so it would
        have failed silently. Exclusion by mounting cannot fail silently,
        because there is no markup on those routes to fail. See
        components/analytics.tsx for the full note.
      */}
      <Analytics />
    </div>
  );
}
