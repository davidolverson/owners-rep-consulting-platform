import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { LogoMark } from "@/components/brand/logo";
import { contact } from "@/lib/contact";
import { NETWORK_DISPLAY_NAMES, type NetworkKey } from "@/lib/network";

/**
 * The five network destinations, as outbound links.
 *
 * The NAMES are read from `NETWORK_DISPLAY_NAMES` rather than retyped. A name
 * typed a second time is a name that drifts: correct "Example Platform" in the module
 * and a hand-typed footer keeps shipping the old spelling with nothing failing,
 * because a string literal has no way to disagree out loud.
 *
 * The URLs are literals because the footer is not CMS-driven and has no key to
 * look one up with. `NETWORK_HOSTS` in the same module remains the AUTHORITY on
 * which host each key may link to - it is what `checkDestinationUrl` enforces on
 * every CMS write. If an href here ever disagrees with that map, the map is
 * right and this list is the bug.
 */
/**
 * ⛔⛔ THIS LIST IS A SECOND COPY OF THE CMS PUBLICATION STATE, AND IT WENT
 * STALE THE FIRST TIME IT WAS TESTED.
 *
 * On 2026-08-20 three destinations were unpublished in `network_entries`.
 * Every CMS-driven surface dropped them the same second. This list did not,
 * because it is a hardcoded array in a component, so the footer of every page
 * on the site kept linking to three businesses the owner had just removed.
 *
 * It is hardcoded because the footer renders inside the marketing layout, and
 * making it read the database would drag the three remaining STATIC marketing
 * routes into force-dynamic for a link list. That trade is deliberate, but it
 * comes with a duty:
 *
 *   ▶ WHEN YOU PUBLISH OR UNPUBLISH A DESTINATION IN /admin/network,
 *     EDIT THIS ARRAY IN THE SAME CHANGE. There is no gate that can catch it
 *     for you - a test cannot read production's publication state, which is
 *     exactly why this comment is long instead of short.
 *
 * The names still come from NETWORK_DISPLAY_NAMES so at least the wording
 * cannot drift; only membership can, and membership is what this warns about.
 */
const networkDestinations: ReadonlyArray<{ key: NetworkKey; href: string }> = [
  { key: "partner-resort", href: "https://resort.example.com/" },
  { key: "partner-homes", href: "https://homes.example.com/" },
  { key: "partner-platform", href: "https://platform.example.com/" },
  { key: "partner-brokerage", href: "https://brokerage.example.com/" },
  { key: "partner-community", href: "https://community.example.com/" },
];

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t-[3px] border-brand-red bg-chrome text-chrome-foreground">
      <div className="mx-auto max-w-[1440px] px-6">
        {/* Four groups from lg up, two from md. The Network column carries the
            longest strings on the page ("Example Resort Residences"),
            so it gets the wider track rather than wrapping every entry to three
            lines. */}
        <div className="grid gap-12 py-16 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1.3fr_1fr]">
          {/* Lockup */}
          <div className="space-y-5">
            <Link href="/" className="inline-flex items-center gap-4">
              <LogoMark className="h-14 w-14" />
              {/*
                Same treatment as the header: one gold, one weight, and the two
                lines letterspaced to equal width. This lockup was MISSED when
                the header's was corrected on 2026-08-13 - it is a duplicate of
                that markup rather than a shared component, so fixing the named
                instance left its sibling shipping white-over-grey.
                tests/brand-lockup.test.ts now holds them together.
              */}
              <span className="font-display text-sm font-medium uppercase leading-[1.15] tracking-[0.14em] sm:text-base text-brand-red">
                <span className="tracking-[0.42em]">SOLUTIONS</span>
                <br />
                <span className="tracking-[0.18em]">CONSTRUCTION</span>
              </span>
            </Link>
            {/*
              A "LIC. & INSURED - THE STATE" line and an "EST. 2023"
              line were removed here on 2026-08-09. No licence or insurance
              evidence has been supplied, and nothing establishes 2023 as a
              start date. Do not restore either, in any spelling or
              abbreviation, without a current certificate or a verified
              founding date in hand. This says nothing about whether a licence
              is required; that is a question for counsel, not for a footer.
            */}
            <div className="mono-label-xs opacity-60 space-y-1">
              <p>ANYTOWN, USA</p>
            </div>
          </div>

          <div className="space-y-3">
            <p className="mono-label opacity-50">Practice</p>
            <ul className="space-y-2 text-sm">
              {/* Consulting leads the list because it leads the site. Red is
                  reserved for the revenue doors: Consulting, Book a Time,
                  Recent Work and Quote. */}
              <li>
                <Link
                  href="/consulting"
                  className="inline-block py-1.5 sm:py-0 hover:text-brand-red transition-colors"
                >
                  Consulting
                </Link>
              </li>
              <li>
                <Link
                  href="/consulting/schedule"
                  className="inline-block py-1.5 sm:py-0 hover:text-brand-red transition-colors"
                >
                  Book a Time
                </Link>
              </li>
              <li>
                <Link
                  href="/consulting/rates"
                  className="inline-block py-1.5 sm:py-0 hover:text-brand-red transition-colors"
                >
                  Rate &amp; Terms
                </Link>
              </li>
              <li>
                <Link
                  href="/consulting/principles"
                  className="inline-block py-1.5 sm:py-0 hover:text-brand-red transition-colors"
                >
                  Principles
                </Link>
              </li>
              {/*
                ⛔ CONSULTING PARTNERS STAY IN "PRACTICE", NOT IN "NETWORK".
                They are two different relationships: a consulting partner is
                somebody this practice works WITH on an engagement, and a
                network destination is a separate business that this practice
                does not own, control or speak for. Merged into one list they
                read as one roster, and "one roster" is exactly the ownership
                implication the network feature exists to avoid. The label is
                "Consulting Partners" rather than "Partners" so the word cannot
                be read across the two groups either.

                This is also the surviving route to /consulting/partners: the
                header bar swapped that slot for "Network" on 2026-08-20, so
                dropping this link would orphan a real page.
              */}
              <li>
                <Link
                  href="/consulting/partners"
                  className="inline-block py-1.5 sm:py-0 hover:text-brand-red transition-colors"
                >
                  Consulting Partners
                </Link>
              </li>
              <li>
                <Link
                  href="/about"
                  className="inline-block py-1.5 sm:py-0 hover:text-brand-red transition-colors"
                >
                  About
                </Link>
              </li>
              <li>
                <Link
                  href="/consulting/inquiry"
                  className="inline-block py-1.5 sm:py-0 hover:text-brand-red transition-colors"
                >
                  Inquiry
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <p className="mono-label opacity-50">Network</p>
            <ul className="space-y-2 text-sm">
              {networkDestinations.map((destination) => (
                <li key={destination.key}>
                  {/*
                    Every one of these leaves the site, so every one of them
                    carries the same three things: `rel="noopener noreferrer"`
                    on the SAME element as the target (a rel written on a
                    wrapper protects nothing), an sr-only phrase so a screen
                    reader user is told the tab changes BEFORE they activate
                    it, and an aria-hidden arrow so a sighted user gets the
                    same warning without the phrase being read twice.
                  */}
                  <a
                    href={destination.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-start gap-1.5 py-1.5 sm:py-0 hover:text-brand-red transition-colors"
                  >
                    <span>{NETWORK_DISPLAY_NAMES[destination.key]}</span>
                    <span className="sr-only">(opens in a new tab)</span>
                    <ArrowUpRight
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60"
                      aria-hidden
                    />
                  </a>
                </li>
              ))}
            </ul>
            {/*
              ⛔ THE NON-OWNERSHIP LINE IS PART OF THE GROUP, NOT DECORATION.
              A column of five business names under this site's own footer
              reads as a portfolio unless it says otherwise, and "our
              companies" is a claim nobody here can support. Readable text, not
              micro-print: the full NETWORK_DISCLOSURE lives on the network
              surfaces where there is room to read it, and shrinking either one
              to grey 10px is the same as not disclosing.
            */}
            <p className="max-w-[34ch] text-xs leading-relaxed opacity-75">
              Separate businesses and third-party websites. Their own terms
              apply.
            </p>
            {/* Hairline, so the internal hub link below is visibly outside the
                list of outbound destinations it points at. */}
            <div className="border-t border-current/20 pt-3">
              <Link
                href="/network"
                className="inline-block py-1.5 sm:py-0 text-sm hover:text-brand-red transition-colors"
              >
                The Network
              </Link>
            </div>
          </div>

          <div className="space-y-3">
            <p className="mono-label opacity-50">Contact</p>
            <div className="space-y-2 text-sm">
              <p>
                <a
                  href={`tel:${contact.phoneTel}`}
                  className="inline-block py-1.5 sm:py-0 font-display text-lg hover:text-brand-red transition-colors"
                >
                  {contact.phoneDisplay}
                </a>
              </p>
              <p>
                <a
                  href={contact.emailHref}
                  className="inline-block py-1.5 sm:py-0 opacity-80 hover:opacity-100 hover:text-brand-red transition-colors break-all"
                >
                  {contact.email}
                </a>
              </p>
              <p className="opacity-60 mono-label-xs">By appointment</p>
              <p>
                {/*
                  min-h/py carry the WCAG 2.5.8 target size. Measured at 390px
                  this was 121x17 - it is the footer's primary action, sitting
                  alone in its own paragraph rather than inline in a sentence,
                  so the standard's inline exception does not apply to it.
                */}
                <Link
                  href="/consulting/schedule"
                  className="inline-flex min-h-[24px] items-center gap-2 py-1 mono-label text-brand-red hover:text-brand-red-strong transition-colors"
                >
                  Book a Time →
                </Link>
              </p>
            </div>
          </div>
        </div>

        <div className="border-t border-current/20 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mono-label-xs">
          {/*
            Was "© 2023-{year} ACME ADVISORY LLC". Two unsupported
            assertions in one line: a corporate form with no verified
            legal-entity evidence, and a start year a copyright range is not
            evidence of. Current year only, trade name only.
          */}
          <p className="opacity-60">© {year} ACME ADVISORY</p>
          <nav
            aria-label="Legal"
            className="flex items-center gap-4"
          >
            <Link
              href="/privacy"
              className="inline-block py-1.5 sm:py-0 opacity-60 hover:opacity-100 transition-opacity"
            >
              Privacy
            </Link>
            <span aria-hidden className="opacity-40">·</span>
            <Link
              href="/terms"
              className="inline-block py-1.5 sm:py-0 opacity-60 hover:opacity-100 transition-opacity"
            >
              Terms
            </Link>
            <span aria-hidden className="opacity-40">·</span>
            <span className="opacity-60">ANYTOWN</span>
          </nav>
        </div>
      </div>
    </footer>
  );
}
