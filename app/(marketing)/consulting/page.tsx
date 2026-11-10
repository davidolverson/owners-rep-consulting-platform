import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";

import { BreadcrumbJsonLd } from "@/components/brand/structured-data";
import { AtmosphereBand } from "@/components/marketing/atmosphere-band";
import { ConsultingCta } from "@/components/marketing/consulting-cta";
import { SheetHero } from "@/components/marketing/sheet-hero";
import { about } from "@/lib/about";
import {
  ConsultingPracticeJsonLd,
  PersonJsonLd,
} from "@/components/marketing/consulting-json-ld";
import { Button } from "@/components/ui/button";
import {
  buildConsultingHub,
  buildConsultingServices,
  CONSULTING_INTAKE_HREF,
} from "@/lib/consulting";
import { atmosphereBands, sheetGrounds } from "@/lib/marketing-imagery";
import { getPublishedRate } from "@/lib/queries/settings";

/**
 * The hub quotes the rate in three places - the meta description, the lede, and
 * the rate panel beside the hero - plus the JSON-LD price search engines read.
 * ⛔ force-dynamic is load-bearing: DATABASE_URL is unreachable during the
 * Docker build, so prerendering would bake in the coded fallback forever.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const hub = buildConsultingHub(await getPublishedRate());
  return {
    title: hub.metaTitle,
    description: hub.metaDescription,
    alternates: { canonical: "/consulting" },
    openGraph: {
      title: `${hub.metaTitle} — Acme Advisory`,
      description: hub.metaDescription,
      images: [hub.ogImage],
    },
  };
}

/** The six sheets reachable from the hub, in reading order. */
function buildSheets(
  services: readonly { slug: string; title: string; lede: string }[],
) {
  return [
    ...services.map((s) => ({
      href: `/consulting/${s.slug}`,
      title: s.title,
      body: s.lede,
    })),
    {
      href: "/consulting/principles",
      title: "The Eight Rules",
      body: "How the work runs on every engagement, whether it is one bathroom or a whole building.",
    },
    {
      href: "/consulting/rates",
      title: "Rate & Engagement Terms",
      body: "The published rate, what a line item looks like, and what does and does not bill as an expense.",
    },
    {
      href: "/consulting/partners",
      title: "Collaboration",
      body: "For general contractors, architects, agents, and investors who want a read rather than a build.",
    },
  ];
}

export default async function ConsultingHubPage() {
  const rate = await getPublishedRate();
  const hub = buildConsultingHub(rate);
  const sheets = buildSheets(buildConsultingServices(rate));

  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Consulting", url: "/consulting" },
        ]}
      />
      <ConsultingPracticeJsonLd hourlyRate={rate.schemaPrice} />
      <PersonJsonLd />

      <SheetHero
        eyebrow={hub.eyebrowRight}
        title={hub.h1}
        accent={hub.h1Accent}
        lede={hub.lede}
        image={sheetGrounds.consulting}
        actions={
          <>
            <Button asChild variant="primary" size="lg">
              <Link href="/consulting/schedule">
                Book a Time <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="chrome" size="lg">
              <Link href={CONSULTING_INTAKE_HREF}>Written inquiry</Link>
            </Button>
          </>
        }
        aside={
          <div className="border border-white/20 bg-black/45">
            <p className="mono-label-xs border-b border-white/15 px-5 py-3 text-white/70">
              {hub.ratePanel.title}
            </p>
            <ul className="divide-y divide-white/10">
              {hub.ratePanel.lines.map((line) => (
                <li key={line} className="px-5 py-4 text-sm text-white/90">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        }
      />

      {/* What an owner's rep actually does */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            WHAT AN OWNER&apos;S REP ACTUALLY DOES
          </p>

          <div className="mb-12 grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
            <h2 className="font-display text-[clamp(1.75rem,3.5vw,3rem)]">
              {hub.whatARepDoes.headline}
              <br />
              <span className="text-brand-red">
                {hub.whatARepDoes.headlineAccent}
              </span>
            </h2>
            <p className="max-w-2xl self-end text-lg text-muted-foreground">
              {hub.whatARepDoes.intro}
            </p>
          </div>

          <ol className="border-t border-border-strong">
            {hub.whatARepDoes.items.map((item) => (
              <li
                key={item.n}
                className="service-row border-b border-border-strong"
              >
                <div className="px-4 py-6 sm:px-6">
                  <div className="space-y-1">
                    <h3 className="font-display text-xl sm:text-2xl">
                      {item.title}
                    </h3>
                    <p className="max-w-2xl text-sm text-muted-foreground">
                      {item.body}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <AtmosphereBand
        image={atmosphereBands.consulting.image}
        caption={atmosphereBands.consulting.caption}
      />

      {/* Who calls */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            WHO CALLS ME
          </p>
          <h2 className="sr-only">Who hires an owner&apos;s representative</h2>
          <ul className="grid border-t border-border-strong sm:grid-cols-2">
            {hub.whoItIsFor.map((who) => (
              <li
                key={who}
                className="flex items-baseline gap-4 border-b border-border px-1 py-4 text-sm sm:px-2"
              >
                <span>{who}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* What is behind it */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            WHAT IS BEHIND IT
          </p>

          <h2 className="mb-10 font-display text-[clamp(1.75rem,3.5vw,3rem)]">
            {hub.whatHeBrings.headline}
            <br />
            <span className="text-brand-red">
              {hub.whatHeBrings.headlineAccent}
            </span>
          </h2>

          <dl className="grid grid-cols-2 gap-y-8 border-t border-border-strong pt-8 lg:grid-cols-4">
            {hub.whatHeBrings.figures.map((f) => (
              <div key={f.label} className="pr-6">
                <dt className="mono-label-xs text-muted-foreground">
                  {f.label}
                </dt>
                <dd className="mt-2">
                  <span className="block font-display text-3xl sm:text-4xl">
                    {f.value}
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    {f.detail}
                  </span>
                </dd>
              </div>
            ))}
          </dl>

          {/*
            This grid publishes the same owner-attested operating history as the
            homepage band and the /about numbers, so it carries the same
            attribution. It was missed on the first pass: the attribution went
            on the two pages that were swept and not on this one, which is
            exactly how a partly-applied decision survives a green check.
            Imported from lib/about rather than retyped - one source, one wording.
          */}
          <p className="mt-6 max-w-3xl text-sm text-muted-foreground">
            {about.figuresNote}
          </p>

          <p className="mt-10 max-w-3xl text-lg text-muted-foreground">
            {hub.whatHeBrings.body}
          </p>
          <p className="mt-6">
            <Link
              href="/about"
              className="mono-label inline-flex items-center gap-2 text-brand-red underline-offset-4 hover:underline"
            >
              {hub.whatHeBrings.aboutLinkLabel}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </p>
        </div>
      </section>

      {/* Sheet index */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            THE SHEETS
          </p>
          <h2 className="sr-only">Consulting sheets</h2>

          <ol className="border-t border-border-strong">
            {sheets.map((sheet) => (
              <li
                key={sheet.href}
                className="service-row border-b border-border-strong"
              >
                <Link
                  href={sheet.href}
                  className="group grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 px-4 py-6 sm:px-6"
                >
                  <div className="space-y-1">
                    <h3 className="font-display text-xl sm:text-2xl">
                      {sheet.title}
                    </h3>
                    <p className="max-w-2xl text-sm text-muted-foreground">
                      {sheet.body}
                    </p>
                  </div>
                  <span className="mono-label flex items-center gap-2 self-start whitespace-nowrap text-brand-red opacity-90 group-hover:opacity-100 sm:self-center">
                    Open <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <ConsultingCta
        headline={hub.cta.headline}
        body={hub.cta.body}
        href={CONSULTING_INTAKE_HREF}
        label={hub.cta.label}
      />
    </>
  );
}
