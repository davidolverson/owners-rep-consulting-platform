import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import ReactDOM from "react-dom";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Boxes,
  ClipboardList,
  Handshake,
  Medal,
  Ruler,
  Shield,
  Building2,
} from "lucide-react";

import { ScrollRail } from "@/components/marketing/scroll-rail";
import { Testimonials } from "@/components/marketing/testimonials";
import { NetworkSection } from "@/components/network/network-section";
import { about } from "@/lib/about";
import { buildConsultingHub, buildConsultingServices } from "@/lib/consulting";
import { getPublishedNetworkEntries } from "@/lib/queries/network";
import { getPublishedRate } from "@/lib/queries/settings";
import type { PublishedRate } from "@/lib/rate";
import { Button } from "@/components/ui/button";

/**
 * Runtime-resolved: reads the published testimonials table, the published
 * network entries, AND the published rate. A static prerender happens during
 * `docker build` with no DATABASE_URL, the queries catch and return their
 * fallbacks, and the build bakes in "no reviews", an empty network, and the
 * coded rate until the next rebuild.
 */
export const dynamic = "force-dynamic";

/* ==========================================================================
 * 2026-08-12 OBSIDIAN CAPITAL HOMEPAGE
 *
 * Layout follows Homepage Asset Pack v2 (full-bleed hero, stats rail,
 * capability bar, featured work strip, bottom CTA). Content stays consulting-
 * only: figures from lib/about + consultingHub.whatHeBrings, services from
 * real consulting capabilities, featured photos from real Anytown renos.
 * Do not invent $250M / 98% / fictional towers from the mock placeholders.
 * ========================================================================== */

export async function generateMetadata(): Promise<Metadata> {
  const rate = await getPublishedRate();
  return {
    title:
      "Acme Advisory — Construction Consulting & Owner's Advisory, Anytown",
    description: `Hourly construction consulting, coaching, and owner-side project oversight support in Anytown. ${rate.compact} an hour, flat, plus expenses. 20 years of running job sites and, by his own count, 50+ Anytown renovations, on your side of the table.`,
    alternates: { canonical: "/" },
    openGraph: {
      title: "Acme Advisory — Anytown",
      description: `Somebody on your side of the table: reading the bids, holding the schedule, walking the work. ${rate.compact} an hour, flat.`,
      type: "website",
    },
  };
}

/** Capability bar — five honest rows mapped onto existing consulting routes. */
const capabilities = [
  {
    title: "Investment Analysis",
    body: "Feasibility reads and bid leveling before capital is committed.",
    href: "/consulting/consultation",
    Icon: BarChart3,
  },
  {
    title: "Project Oversight",
    body: "On-time, on-budget delivery support from your side of the table.",
    href: "/consulting/project-management",
    Icon: Boxes,
  },
  {
    title: "Owner Representation",
    body: "Advocating for your money, your date, and your resale.",
    href: "/consulting/project-management",
    Icon: Handshake,
  },
  {
    title: "Cost & Risk",
    body: "Change-order reads and schedule calls that protect value.",
    href: "/consulting/consultation",
    Icon: Shield,
  },
  {
    title: "Coaching",
    body: "Hourly guidance from concept through completion decisions.",
    href: "/consulting/coaching",
    Icon: ClipboardList,
  },
] as const;

/**
 * Featured strip uses REAL renovation photos already on the site — evidence
 * for the credential claim, not a remodel catalog to hire from.
 */
const featuredWork = [
  {
    src: "/img/projects/northside-kitchen-after.webp",
    title: "Northside Kitchen",
    detail: "Full renovation · Anytown",
  },
  {
    src: "/img/projects/oldtown-exterior-after.webp",
    title: "Old Town Exterior",
    detail: "Rowhouse rehab · Anytown",
  },
  {
    src: "/img/projects/westcounty-livingroom-after.webp",
    title: "West County Living Room",
    detail: "Interior renovation · West County",
  },
  {
    src: "/img/projects/midtown-bath-after.webp",
    title: "Midtown Bath",
    detail: "Finish work · Anytown",
  },
  {
    src: "/img/projects/northside-addition-after.webp",
    title: "Northside Addition",
    detail: "Addition · Anytown",
  },
] as const;

export default async function HomePage() {
  ReactDOM.preload("/img/hero/coastal-sunset.webp", {
    as: "image",
    type: "image/webp",
    fetchPriority: "high",
  });

  // One read, handed down. Two reads on one render could disagree if the rate
  // changed between them, and the hero would quote a different number to the
  // intake sheet on the same screen.
  //
  // The network read rides alongside it rather than in front of it. Awaiting a
  // second query before the rate would add its latency to the rate's on every
  // homepage render, and the two have nothing to say to each other: the network
  // section never touches the rate, and the rate keeps its single gateway.
  const [rate, networkEntries] = await Promise.all([
    getPublishedRate(),
    getPublishedNetworkEntries(),
  ]);
  const hub = buildConsultingHub(rate);

  return (
    <>
      <Hero rate={rate} hub={hub} />
      <CapabilityBar />
      {/* Rendered bare, with no wrapper. NetworkSection returns null when there
          is nothing published, and a decorated container here would survive
          that null and paint an empty band between the capability bar and the
          featured strip. The section owns its own padding and borders. */}
      <NetworkSection entries={networkEntries} />
      <FeaturedWork />
      <Testimonials />
      <SheetIntake rate={rate} hub={hub} />
      <ClosingCta />
    </>
  );
}

type HubCopy = ReturnType<typeof buildConsultingHub>;

/* ---------------------------------------------------------------- */
/* HERO — full-bleed Obsidian Capital                                */
/* ---------------------------------------------------------------- */
/**
 * Presentation-only icons for the stats rail, in the order lib/about publishes
 * the figures. The mock pairs every stat with a gold line mark, and the figures
 * themselves carry no icon field because they are owner-attested FACTS, not
 * design tokens. Keeping the mapping here means a copy change to lib/about can
 * never accidentally repaint a stat, and a figure added there simply renders
 * without a mark rather than borrowing the wrong one.
 */
const STAT_ICONS = [Medal, Building2, Handshake, Ruler] as const;

function Hero({ rate, hub }: { rate: PublishedRate; hub: HubCopy }) {
  const stats = hub.whatHeBrings.figures;

  return (
    <section className="relative isolate min-h-[max(420px,44vh)] overflow-hidden bg-chrome text-chrome-foreground">
      <Image
        src="/img/hero/coastal-sunset.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className="object-cover object-center"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/65 to-black/35"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/40"
      />

      <div className="relative mx-auto flex min-h-[max(420px,44vh)] max-w-[1440px] flex-col justify-center gap-10 px-6 pb-12 pt-20 lg:flex-row lg:items-center lg:justify-between lg:pb-11 lg:pt-14">
        <div className="max-w-3xl reveal">
          <p className="mono-label-xs mb-5 text-brand-red">
            FROM VISION TO VALUE
          </p>
          {/* Scale is the asset pack's, measured off it rather than guessed:
              three lines occupying ~155px at a 1536 comp width, i.e. ~46px per
              line. The previous clamp topped out at 4.25rem/68px, which is half
              again as large and pushed the capability bar off the first screen
              on its own. */}
          {/* ⛔ leading-[1.05], not 1.08. tests/brand-consistency.test.ts ties
              every interior SheetHero to the homepage's typography, so nudging
              it here silently drifts eleven other pages. The 3% was invisible
              and the shared system is worth more than the nudge. */}
          <h1 className="font-display text-[clamp(1.9rem,3.3vw,3.25rem)] leading-[1.05] tracking-[-0.01em] text-white">
            STRATEGIC ADVICE.
            <br />
            SMARTER INVESTMENTS.
            <br />
            <span className="text-brand-red">STRONGER RETURNS.</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-white/80 sm:text-lg">
            Construction and real estate consulting that transforms opportunity
            into lasting value — {rate.display}/hr, flat, plus expenses.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Button asChild variant="primary" size="lg">
              <Link href="/consulting/schedule">
                Book a Time
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="chrome" size="lg">
              <Link href="/consulting">
                Explore consulting
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>

        {/* Stats rail — honest figures from consultingHub / about.
            Treatment matches Homepage Asset Pack v2: a gold line mark, the
            figure, and its caption, separated by hairline rules and sitting
            directly on the photograph. It was a tinted card with no marks. */}
        <aside className="reveal reveal-delay-2 grid w-full max-w-md grid-cols-2 sm:grid-cols-2 lg:w-64 lg:grid-cols-1">
          {stats.map((stat, i) => {
            const Mark = STAT_ICONS[i];
            return (
              <div
                key={stat.label}
                /* The rule belongs BETWEEN stats, and "between" depends on the
                   column count. Suppressing it on the first item only is right
                   in the single column from lg up; in the two-column phone
                   grid it left a hairline over the second stat and none over
                   the first, which reads as a mistake rather than a divider. */
                className="flex items-center gap-3 border-t border-white/15 py-4 lg:first:border-t-0 lg:last:pb-0"
              >
                {Mark ? (
                  <Mark
                    className="h-6 w-6 shrink-0 text-brand-red"
                    strokeWidth={1.25}
                    aria-hidden
                  />
                ) : null}
                <div className="min-w-0">
                  <p className="font-display text-2xl leading-none text-brand-red sm:text-[28px]">
                    {stat.value}
                  </p>
                  <p className="mt-1.5 text-[10px] font-medium uppercase tracking-[0.16em] text-white/70">
                    {stat.label}
                  </p>
                </div>
              </div>
            );
          })}
        </aside>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- */
/* CAPABILITY BAR                                                    */
/* ---------------------------------------------------------------- */
function CapabilityBar() {
  return (
    <section className="border-b border-border bg-surface">
      <div className="mx-auto grid max-w-[1440px] divide-y divide-border lg:grid-cols-5 lg:divide-x lg:divide-y-0">
        {capabilities.map(({ title, body, href, Icon }) => (
          <Link
            key={title}
            href={href}
            className="service-row group flex flex-col gap-3 px-6 py-9 transition-colors hover:bg-background"
          >
            {/* Icon and label share a row, as in the asset pack. Stacking the
                icon above the label cost a line of vertical rhythm on every
                one of the five and made the bar taller than the comp. */}
            <div className="flex items-start gap-3">
              <Icon
                className="h-5 w-5 shrink-0 text-brand-red transition-transform duration-200 group-hover:translate-x-0.5"
                strokeWidth={1.5}
                aria-hidden
              />
              <p className="text-xs font-semibold uppercase tracking-[0.16em]">
                {title}
              </p>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {body}
            </p>
            {/* The mock shows a persistent gold arrow on every capability, not
                a hover-revealed "Learn more". A hover-only affordance is also
                invisible on touch, where there is no hover at all, so the row
                read as unclickable on a phone. The accessible name still comes
                from the card's own text, so the arrow stays decorative. */}
            <span className="mt-auto inline-flex items-center pt-3 text-brand-red transition-transform duration-200 group-hover:translate-x-1">
              <ArrowRight className="h-4 w-4" aria-hidden />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- */
/* FEATURED WORK — credential evidence, not a hire-us remodel grid   */
/* ---------------------------------------------------------------- */
function FeaturedWork() {
  return (
    <section className="border-b border-border bg-background py-16 sm:py-20">
      <div className="mx-auto max-w-[1440px] px-6">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mono-label-xs mb-2 text-brand-red">FEATURED WORK</p>
            <h2 className="font-display text-3xl tracking-tight sm:text-4xl">
              Evidence behind the advice.
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
              {about.figuresNote}
            </p>
          </div>
          <Link
            href="/about"
            className="inline-flex items-center gap-2 text-sm font-medium text-brand-red transition-colors hover:text-brand-red-strong"
          >
            About the operator
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <ScrollRail label="Featured work">
          {featuredWork.map((item) => (
            <article
              key={item.src}
              className="group relative w-[min(78vw,300px)] shrink-0 snap-start overflow-hidden border border-border bg-surface"
            >
              <div className="relative aspect-[4/5] overflow-hidden">
                <Image
                  src={item.src}
                  alt={item.title}
                  fill
                  sizes="300px"
                  className="img-settle object-cover"
                />
                <div
                  aria-hidden
                  className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent"
                />
                <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                  <p className="gold-rule pb-2 text-sm font-semibold uppercase tracking-[0.12em]">
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs text-white/75">{item.detail}</p>
                </div>
              </div>
            </article>
          ))}
        </ScrollRail>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- */
/* INTAKE                                                            */
/* ---------------------------------------------------------------- */
function SheetIntake({ rate, hub }: { rate: PublishedRate; hub: HubCopy }) {
  return (
    <section className="border-b border-border bg-surface">
      <div className="mx-auto grid max-w-[1440px] gap-12 px-6 py-16 sm:py-20 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-16">
        <div>
          <p className="mono-label-xs mb-3 text-brand-red">START HERE</p>
          <h2 className="font-display text-3xl tracking-tight sm:text-4xl">
            {hub.h1} <span className="text-brand-red">{hub.h1Accent}</span>
          </h2>
          <p className="mt-4 max-w-xl leading-relaxed text-muted-foreground">
            {hub.lede}
          </p>
          <ul className="mt-8 space-y-3">
            {buildConsultingServices(rate).map((s) => (
              <li key={s.slug}>
                <Link
                  href={`/consulting/${s.slug}`}
                  className="group inline-flex items-center gap-2 border-b border-transparent pb-0.5 text-sm font-medium transition-colors hover:border-brand-red hover:text-brand-red"
                >
                  {s.navLabel}
                  <ArrowUpRight className="h-3.5 w-3.5 opacity-50 transition-opacity group-hover:opacity-100" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative border border-border bg-background p-8 sm:p-10">
          <div
            aria-hidden
            className="absolute left-0 top-0 h-full w-[3px] bg-brand-red"
          />
          <Building2
            className="mb-5 h-6 w-6 text-brand-red"
            strokeWidth={1.5}
          />
          <p className="font-display text-2xl sm:text-3xl">Book the hour.</p>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Pick a slot on the calendar, or send a written inquiry if you would
            rather start on paper. First response target: one business day.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild variant="primary">
              <Link href="/consulting/schedule">
                Book a Time
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/consulting/inquiry">Written inquiry</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- */
/* CLOSING CTA                                                       */
/* ---------------------------------------------------------------- */
function ClosingCta() {
  return (
    <section className="relative overflow-hidden border-b border-border bg-chrome text-chrome-foreground">
      <div
        aria-hidden
        className="absolute inset-0 opacity-35"
        style={{
          backgroundImage: "url(/img/textures/black-gold-marble.webp)",
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/40 to-transparent"
      />
      <div className="relative mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-8 px-6 py-16 sm:flex-row sm:items-center sm:py-20">
        <div className="max-w-2xl">
          <p className="mono-label-xs mb-4 text-brand-red">
            LET&apos;S BUILD SOMETHING EXTRAORDINARY
          </p>
          <p className="font-display text-2xl leading-snug text-white sm:text-3xl">
            Partner with us to turn your vision into lasting value.
          </p>
        </div>
        <Button asChild variant="primary" size="lg">
          <Link href="/consulting/schedule">
            Book a Time
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </div>
    </section>
  );
}
