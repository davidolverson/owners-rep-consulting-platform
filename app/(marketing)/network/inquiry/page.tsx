import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { BreadcrumbJsonLd } from "@/components/brand/structured-data";
import { LeadForm } from "@/components/leads/lead-form";
import { SheetHero } from "@/components/marketing/sheet-hero";
import { Button } from "@/components/ui/button";
import { sheetGrounds } from "@/lib/marketing-imagery";
import { NETWORK_DISCLOSURE } from "@/lib/network";
import { getPublishedNetworkEntries } from "@/lib/queries/network";

/**
 * Network intake.
 *
 * REUSES THE EXISTING LEAD PIPELINE ON PURPOSE, exactly as the consulting
 * intake does. There is one lead form, one validator, one server action and one
 * notify path on this site, and this page renders that form unmodified. The
 * pre-hydration GET guard, the TCPA consent control and its server-side
 * timestamp, the honeypot, the min-fill timer and the rate limiter all come
 * along for free and cannot be forgotten here. A second network-only form is
 * how each of those gets reintroduced as a bug, so there is not one.
 *
 * ⛔ `intakeKind="network"` IS PASSED EXPLICITLY AND HAS NO DEFAULT. The prop it
 * replaced was optional and defaulted to the retired remodel arm, so the
 * obvious way to render the form quietly produced the wrong intake with nothing
 * failing. Do not wrap this call in anything that supplies a default.
 *
 * ⛔ NO `?destination=` CHECK LIVES HERE. The form already validates the query
 * string against the `destinations` array below, and the server action
 * re-checks publication at write time. A third partial check on this page is
 * one more thing that can disagree with the other two, and a validator that
 * disagrees is worse than no validator: it rejects live destinations.
 *
 * ⛔ force-dynamic is load-bearing. This page READS THE DATABASE for the
 * published destinations, and DATABASE_URL is unreachable during the Docker
 * build - the query layer returns [] by design rather than failing the build.
 * Prerendering would therefore bake "no destinations" into the HTML forever,
 * and the page would look exactly like a missing migration.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ask About a Connected Destination",
  description:
    "Tell Alex what you are trying to accomplish and your request is routed to the connected destination that fits, or he tells you plainly that the network is not the right fit. Each destination is a separate business.",
  alternates: { canonical: "/network/inquiry" },
  openGraph: {
    title: "Ask About a Connected Destination · Acme Advisory",
    description:
      "One request, routed to the connected destination that fits. Every destination is a separate business with its own terms.",
    images: [sheetGrounds.inquiry],
  },
  // Indexable: this is a conversion page, not a confirmation page.
  robots: { index: true, follow: true },
};

/**
 * Placeholder for the client-only intake form.
 *
 * `role="status"` announces once rather than describing every grey box: a
 * screen-reader user needs to know the form is coming, not how many rectangles
 * are standing in for it. The boxes themselves are aria-hidden for the same
 * reason. No pulse animation, because `prefers-reduced-motion` is not worth
 * spending on a placeholder that exists for a few hundred milliseconds.
 */
function LeadFormSkeleton() {
  return (
    <div className="space-y-6">
      <p role="status" className="sr-only">
        Loading the inquiry form.
      </p>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} aria-hidden className="space-y-2">
          <div className="h-3 w-28 bg-foreground/10" />
          <div className="h-12 w-full border border-border bg-background" />
        </div>
      ))}
      <div aria-hidden className="h-12 w-40 bg-foreground/10" />
    </div>
  );
}

export default async function NetworkInquiryPage() {
  const entries = await getPublishedNetworkEntries();
  const destinations = entries.map((entry) => ({
    key: entry.key,
    title: entry.title,
  }));

  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Network", url: "/network" },
          { name: "Ask About a Destination", url: "/network/inquiry" },
        ]}
      />

      <SheetHero
        eyebrow="NETWORK INQUIRY"
        title="NOT SURE WHICH DOOR TO OPEN?"
        lede="Tell Alex what you are trying to accomplish. Your request will be routed to the right destination, or he will tell you plainly when the network is not the right fit."
        image={sheetGrounds.inquiry}
      />

      <section className="border-b border-border-strong bg-background">
        <div className="mx-auto grid max-w-[1440px] gap-10 px-6 py-14 lg:grid-cols-[1.4fr_1fr] lg:gap-12">
          <div className="border border-border-strong">
            <p className="mono-label-xs border-b border-border-strong border-t-[3px] border-t-brand-red bg-surface px-5 py-3 text-brand-red">
              NETWORK INQUIRY
            </p>
            <div className="bg-surface p-6 sm:p-8">
              {destinations.length === 0 ? (
                /*
                 * ⛔ NO DESTINATIONS PUBLISHED MEANS NO FORM.
                 *
                 * The network intake's first required field is a destination
                 * select. Rendering the form with an empty select is a dead end
                 * that looks like a working funnel: the visitor fills in their
                 * name, their phone, their details, ticks the consent box, and
                 * then finds there is nothing to choose. They leave believing
                 * the site is broken, and the practice never learns they came.
                 *
                 * Saying so and pointing at the intake that IS open costs one
                 * branch and keeps the lead.
                 */
                <div className="space-y-6">
                  <p className="text-lg">
                    There are no connected destinations published right now.
                  </p>
                  <p className="text-sm leading-relaxed">
                    Nothing is being routed through the network at the moment,
                    so there is no honest way to take a request for one. If you
                    want to talk to Alex about your own project, the
                    consulting intake is open and he reads those himself.
                  </p>
                  <Button asChild variant="primary" size="lg">
                    <Link href="/consulting/inquiry">
                      Start a consulting inquiry
                    </Link>
                  </Button>
                </div>
              ) : (
                <>
                  {/*
                   * The fallback was `null` on the consulting intake and this
                   * form is CLIENT-ONLY for the same reason here: LeadForm
                   * calls useSearchParams(), so the whole subtree is excluded
                   * from the server render and this page ships with zero form
                   * markup in its HTML. With `null`, everything under the
                   * "NETWORK INQUIRY" header is blank until the JS arrives, and
                   * on a slow phone the only intake path on this page looks
                   * broken rather than loading.
                   *
                   * A skeleton is not decoration here: it is the difference
                   * between "loading" and "broken".
                   */}
                  <Suspense fallback={<LeadFormSkeleton />}>
                    <LeadForm
                      intakeKind="network"
                      destinations={destinations}
                      successHref="/network/inquiry/success"
                      defaultSource="ref:network"
                    />
                  </Suspense>
                </>
              )}
            </div>
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="border border-border-strong bg-surface">
              <p className="mono-label-xs border-b border-border-strong px-5 py-3 text-brand-red">
                WHAT YOU ARE SENDING
              </p>
              <ul className="divide-y divide-border">
                <li className="px-5 py-4 text-sm">
                  <strong>One request, one reader.</strong> Alex reads these
                  himself. First response inside one business day.
                </li>
                <li className="px-5 py-4 text-sm">
                  <strong>Routing, not a referral promise.</strong> He will tell
                  you which destination fits your question, or that none of them
                  do.
                </li>
                <li className="px-5 py-4 text-sm">
                  <strong>No pricing is set here.</strong> Every destination
                  publishes and controls its own numbers.
                </li>
              </ul>

              {/*
               * ⛔ THE DISCLOSURE IS BODY COPY, NOT FINE PRINT.
               *
               * It is the sentence that stops this page reading as though
               * Acme Advisory owns, sells, or represents the linked
               * businesses. Set at text-sm with inherited foreground colour and
               * placed next to the form, because a disclosure rendered at
               * opacity-50 in a footer is a disclosure the reader never saw,
               * which is the same as not shipping it.
               */}
              <div className="border-t border-border-strong px-5 py-4">
                <p className="mono-label-xs mb-3 text-brand-red">DISCLOSURE</p>
                <p className="text-sm leading-relaxed">{NETWORK_DISCLOSURE}</p>
              </div>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
