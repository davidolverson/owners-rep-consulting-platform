import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ArrowUpRight } from "lucide-react";

import {
  BreadcrumbJsonLd,
  FaqJsonLd,
} from "@/components/brand/structured-data";
import { ConsultingCta } from "@/components/marketing/consulting-cta";
import {
  ConsultingPracticeJsonLd,
  ConsultingServiceJsonLd,
} from "@/components/marketing/consulting-json-ld";
import { SheetHero } from "@/components/marketing/sheet-hero";
import { Button } from "@/components/ui/button";
import {
  buildConsultingServices,
  CONSULTING_INTAKE_HREF,
  consultingSlugs,
  getConsultingService,
} from "@/lib/consulting";
import {
  BILLING_INCREMENT_DISPLAY,
  NET_TERMS_DAYS,
} from "@/lib/consulting-terms";
import { sheetGrounds, type SheetGroundKey } from "@/lib/marketing-imagery";
import { getPublishedRate } from "@/lib/queries/settings";

/**
 * Each service sheet states the rate in its eyebrow, its cost headline, its
 * meta description and its JSON-LD price. ⛔ force-dynamic is load-bearing:
 * DATABASE_URL is unreachable during the Docker build, so a prerendered sheet
 * would publish the coded fallback forever with nothing failing.
 *
 * generateStaticParams stays: it still enumerates the routes for the sitemap.
 * It reads consultingSlugs, which is deliberately rate-free so the route list
 * never needs a database round trip.
 */
export const dynamic = "force-dynamic";

const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "https://example.com";

type Params = Promise<{ slug: string }>;

export function generateStaticParams() {
  return consultingSlugs.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { slug } = await params;
  const service = getConsultingService(slug, await getPublishedRate());
  if (!service) return { title: "Not found" };

  return {
    title: service.metaTitle,
    description: service.metaDescription,
    alternates: { canonical: `/consulting/${service.slug}` },
    openGraph: {
      title: `${service.title} — Acme Advisory`,
      description: service.metaDescription,
      images: [service.ogImage],
    },
  };
}

export default async function ConsultingServicePage({
  params,
}: {
  params: Params;
}) {
  const { slug } = await params;
  const rate = await getPublishedRate();
  const service = getConsultingService(slug, rate);
  if (!service) notFound();

  const others = buildConsultingServices(rate).filter(
    (s) => s.slug !== service.slug,
  );
  const ground =
    sheetGrounds[service.slug as SheetGroundKey] ?? sheetGrounds.consulting;

  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Consulting", url: "/consulting" },
          { name: service.title, url: `/consulting/${service.slug}` },
        ]}
      />
      {/* @id resolution is PER DOCUMENT. ConsultingServiceJsonLd points its
          `provider` at PRACTICE_ID, and the only node that defines that @id is
          this one - which used to be rendered on the hub alone, so the three
          sheets that actually rank for the service terms shipped a Service with
          an unresolvable provider, and the published hourly rate and area
          served were invisible on every one of them. The @id is stable, so
          emitting it here deduplicates against the hub rather than doubling. */}
      <ConsultingPracticeJsonLd hourlyRate={rate.schemaPrice} />
      <ConsultingServiceJsonLd
        name={service.title}
        description={service.metaDescription}
        url={`${SITE_URL}/consulting/${service.slug}`}
        imageUrl={`${SITE_URL}${service.ogImage}`}
        hourlyRate={rate.schemaPrice}
      />
      <FaqJsonLd items={service.faq} />

      <SheetHero
        eyebrow={service.eyebrowRight}
        title={service.h1}
        accent={service.h1Accent}
        lede={service.lede}
        image={ground}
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
              {service.navLabel.toUpperCase()}
            </p>
            <dl className="divide-y divide-white/10">
              <div className="flex items-baseline justify-between gap-4 px-5 py-4">
                <dt className="mono-label-xs text-white/55">RATE</dt>
                <dd className="text-sm text-white/90">
                  {rate.display} / hr, flat
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 px-5 py-4">
                <dt className="mono-label-xs text-white/55">INCREMENT</dt>
                <dd className="text-sm text-white/90">
                  {BILLING_INCREMENT_DISPLAY} hr (quarter hour)
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 px-5 py-4">
                <dt className="mono-label-xs text-white/55">TERMS</dt>
                <dd className="text-sm text-white/90">Net {NET_TERMS_DAYS}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 px-5 py-4">
                <dt className="mono-label-xs text-white/55">FIRST RESPONSE</dt>
                <dd className="text-sm text-white/90">
                  Inside one business day
                </dd>
              </div>
            </dl>
          </div>
        }
      />

      {/* The problem */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            THE PROBLEM
          </p>
          <div className="grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
            <h2 className="font-display text-[clamp(1.75rem,3.5vw,3rem)] leading-[1.05]">
              {service.problem.headline}
              <br />
              <span className="text-brand-red">
                {service.problem.headlineAccent}
              </span>
            </h2>
            <p className="max-w-2xl self-end text-lg text-muted-foreground">
              {service.problem.body}
            </p>
          </div>
        </div>
      </section>

      {/* What you get */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            WHAT YOU GET
          </p>
          <h2 className="mb-10 font-display text-[clamp(1.75rem,3.5vw,3rem)]">
            ON THE <span className="text-brand-red">INVOICE.</span>
          </h2>
          <ol className="border-t border-border-strong">
            {service.delivers.map((item) => (
              <li
                key={item}
                className="grid grid-cols-[1fr] items-baseline gap-x-6 border-b border-border px-1 py-5 sm:px-2"
              >
                <span className="max-w-3xl">{item}</span>
              </li>
            ))}
          </ol>

          {/*
            Affirmative scope boundary. Rendered directly under what the
            engagement delivers, because that is the list a reader could
            otherwise read as "he runs the job". Visible body copy on purpose -
            not a footnote, not a tooltip, and not buried in Terms, since the
            statement is only worth anything where the offer is made.
          */}
          {service.boundary ? (
            <p className="mt-10 max-w-3xl border-l-2 border-brand-red pl-5 text-sm text-muted-foreground">
              {service.boundary}
            </p>
          ) : null}
        </div>
      </section>

      {/* How the engagement runs */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            HOW THE ENGAGEMENT RUNS
          </p>
          <h2 className="sr-only">How the engagement runs</h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {service.engagement.map((step) => (
              <div key={step.n} className="border-t-2 border-brand-red pt-5">
                <span className="font-display text-4xl leading-none text-brand-red">
                  {step.n}
                </span>
                <h3 className="mt-3 mb-2 font-display text-xl">{step.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* What it costs */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            WHAT IT COSTS
          </p>
          <div className="grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
            <div>
              <h2 className="font-display text-[clamp(1.75rem,3.5vw,3rem)] leading-none">
                {service.cost.headline}
              </h2>
              <div className="mt-10 inline-block self-start">
                <div className="stamp text-base">
                  {service.cost.stamp.line1}
                  <span className="mt-1 text-xs opacity-80">
                    {service.cost.stamp.line2}
                  </span>
                </div>
              </div>
            </div>
            <div className="self-end">
              <p className="max-w-2xl text-lg text-muted-foreground">
                {service.cost.body}
              </p>
              <p className="mt-6">
                <Link
                  href="/consulting/rates"
                  className="mono-label inline-flex items-center gap-2 text-brand-red underline-offset-4 hover:underline"
                >
                  Full rate &amp; engagement terms
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* What this is not */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            WHAT THIS IS NOT
          </p>
          <div className="mb-10 grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
            <h2 className="font-display text-[clamp(1.75rem,3.5vw,3rem)]">
              NOT
              <br />
              <span className="text-brand-red">INCLUDED.</span>
            </h2>
            <p className="max-w-2xl self-end text-lg text-muted-foreground">
              The exclusions matter as much as the scope. Anything on this list
              is either a different hire or a different contract, and you should
              hear that before you pay for an hour of it.
            </p>
          </div>
          <ul className="border-t border-border-strong">
            {service.notIncluded.map((item) => (
              <li
                key={item}
                className="grid grid-cols-[1fr] items-baseline gap-x-6 border-b border-border px-1 py-5 sm:px-2"
              >
                <span className="mono-label-xs text-brand-red" aria-hidden>
                  NO
                </span>
                <span className="max-w-3xl text-muted-foreground">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Questions */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">QUESTIONS</p>
          <h2 className="mb-10 font-display text-[clamp(1.75rem,3.5vw,3rem)]">
            STRAIGHT <span className="text-brand-red">ANSWERS.</span>
          </h2>
          <dl className="border-t border-border-strong">
            {service.faq.map((item) => (
              <div
                key={item.question}
                className="grid gap-2 border-b border-border py-6 lg:grid-cols-[1fr_2fr] lg:gap-12"
              >
                <dt className="font-display text-lg sm:text-xl">
                  {item.question}
                </dt>
                <dd className="max-w-2xl text-muted-foreground">
                  {item.answer}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Cross-links */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-14">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            OTHER SHEETS
          </p>
          <h2 className="sr-only">Other consulting sheets</h2>
          <ul className="border-t border-border-strong">
            {[
              ...others.map((o) => ({
                href: `/consulting/${o.slug}`,
                label: o.title,
              })),
              { href: "/consulting/principles", label: "The Eight Rules" },
              { href: "/consulting", label: "Consulting Overview" },
            ].map((link) => (
              <li key={link.href} className="border-b border-border">
                <Link
                  href={link.href}
                  className="mono-label flex items-center justify-between gap-4 py-4 hover:text-brand-red"
                >
                  <span>{link.label}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <ConsultingCta
        headline="Tell me what you are looking at."
        body="First response inside one business day. Nothing bills until we have agreed there is an engagement and you have seen the estimated hours."
        href={CONSULTING_INTAKE_HREF}
        label="Written inquiry"
      />
    </>
  );
}
