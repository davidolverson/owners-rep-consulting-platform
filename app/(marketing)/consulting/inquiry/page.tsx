import type { Metadata } from "next";
import { Suspense } from "react";

import { BreadcrumbJsonLd } from "@/components/brand/structured-data";
import { LeadForm } from "@/components/leads/lead-form";
import { SheetHero } from "@/components/marketing/sheet-hero";
import { buildConsultingInquiry } from "@/lib/consulting";
import { sheetGrounds } from "@/lib/marketing-imagery";
import { getPublishedRate } from "@/lib/queries/settings";

/**
 * Consulting intake.
 *
 * REUSES THE EXISTING LEAD PIPELINE ON PURPOSE. There is exactly one lead form,
 * one validator, one server action and one notify path on this site, and this
 * page renders that form unmodified. Everything the form already guarantees
 * comes along for free and cannot be forgotten here: the `action` guard that
 * kills the pre-hydration native GET, the TCPA <PhoneConsent> control and its
 * server-side consent timestamp, the honeypot, the min-fill-time check and the
 * rate limiter. A second consulting-only form is how those get reintroduced as
 * bugs, so there is not one.
 *
 * ATTRIBUTION: every link into this page carries `?ref=consulting` (or
 * `?ref=partner`), which deriveLeadSource() in components/leads/lead-form.tsx
 * stores as `ref:consulting` on the lead. `defaultSource` below catches the
 * rest - somebody who typed the URL, or navigated here from inside the site -
 * so an in-house arrival is not filed as "Direct".
 *
 * The `variant` prop is the whole consulting customisation: it swaps the
 * budget question for a project-value question, adds the two qualifying
 * selects, relabels the button, and lands on the consulting confirmation.
 *
 * THE SIDEBAR QUOTES THE RATE, so this page reads the live one. It is the last
 * number a prospect sees before they send the enquiry, which makes it the worst
 * place on the site to publish a price nobody is charging any more.
 * ⛔ force-dynamic is load-bearing: DATABASE_URL is unreachable during the
 * Docker build, so prerendering would bake in the coded fallback forever.
 */

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const sheet = buildConsultingInquiry(await getPublishedRate());
  return {
    title: sheet.metaTitle,
    description: sheet.metaDescription,
    alternates: { canonical: "/consulting/inquiry" },
    openGraph: {
      title: `${sheet.metaTitle} — Acme Advisory`,
      description: sheet.metaDescription,
      images: [sheet.ogImage],
    },
    // Indexable: this is a conversion page, not a confirmation page.
    robots: { index: true, follow: true },
  };
}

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

export default async function ConsultingInquiryPage() {
  const sheet = buildConsultingInquiry(await getPublishedRate());

  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Consulting", url: "/consulting" },
          { name: "Start an Engagement", url: "/consulting/inquiry" },
        ]}
      />

      <SheetHero
        eyebrow={sheet.eyebrowRight}
        title={sheet.h1}
        accent={sheet.h1Accent}
        lede={sheet.lede}
        image={sheetGrounds.inquiry}
      />

      <section className="border-b border-border-strong bg-background">
        <div className="mx-auto grid max-w-[1440px] gap-10 px-6 py-14 lg:grid-cols-[1.4fr_1fr] lg:gap-12">
          <div className="border border-border-strong">
            <p className="mono-label-xs border-b border-border-strong border-t-[3px] border-t-brand-red bg-surface px-5 py-3 text-brand-red">
              CONSULTING INQUIRY
            </p>
            <div className="bg-surface p-6 sm:p-8">
              {/*
               * The fallback was `null`, and this form is CLIENT-ONLY: LeadForm
               * calls useSearchParams(), so the whole subtree is excluded from
               * the server render. Measured: the inquiry page ships with zero
               * form markup in its HTML. With `null`, everything under the
               * "CONSULTING INQUIRY" header was blank until the JS arrived - on
               * a slow phone the site's ONLY working intake path looks broken
               * rather than loading, and this is the path people land on
               * whenever the calendar has no hours in it.
               *
               * A skeleton is not decoration here: it is the difference between
               * "loading" and "broken".
               */}
              <Suspense fallback={<LeadFormSkeleton />}>
                <LeadForm
                  intakeKind="consulting"
                  successHref="/consulting/inquiry/success"
                  defaultSource="ref:consulting"
                />
              </Suspense>
            </div>
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="border border-border-strong bg-surface">
              <p className="mono-label-xs border-b border-border-strong px-5 py-3 text-brand-red">
                {sheet.sidebar.right}
              </p>
              <ul className="divide-y divide-border">
                {sheet.sidebar.items.map((item) => (
                  <li key={item.lead} className="px-5 py-4 text-sm">
                    <strong>{item.lead}</strong> {item.rest}
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
