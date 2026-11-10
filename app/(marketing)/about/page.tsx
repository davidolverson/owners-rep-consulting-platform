import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";

import { LogoMark } from "@/components/brand/logo";
import { BreadcrumbJsonLd } from "@/components/brand/structured-data";
import { AtmosphereBand } from "@/components/marketing/atmosphere-band";
import { SheetHero } from "@/components/marketing/sheet-hero";
import { Button } from "@/components/ui/button";
import { about } from "@/lib/about";
import { NET_TERMS_DAYS } from "@/lib/consulting-terms";
import { atmosphereBands, sheetGrounds } from "@/lib/marketing-imagery";
import { ABOUT_PORTRAIT_KEY, mediaUrl } from "@/lib/media";
import { getOverriddenMediaKeys } from "@/lib/queries/media";
import { getPublishedRate } from "@/lib/queries/settings";

/**
 * RUNTIME-RESOLVED ON PURPOSE. This page reads site_media to decide whether
 * Alex's uploaded portrait exists.
 *
 * Without this line the page is prerendered during `docker build`, where
 * DATABASE_URL is unset. getOverriddenMediaKeys() catches the connection error
 * by design and returns an empty Set, so the build bakes in "no portrait" and
 * the uploaded photo silently reverted to the logo placeholder after every
 * redeploy - the exact bug this fixes. A defensive catch plus a static render
 * is indistinguishable from an empty table, so any page reading the DB has to
 * be dynamic.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "About",
  description:
    // "By his own count" added 2026-08-10. Metadata is a public claim surface,
    // and a search result carries these figures to people who never see the
    // attribution line under the /about stat grid.
    "Alex Builder's hourly construction consulting and owner's-representative practice in Anytown. Twenty years in the trades. By his own count, 50+ renovations and $10M+ property handled. One person, every engagement.",
  alternates: { canonical: "/about" },
  openGraph: {
    title: "About — Acme Advisory",
    description:
      // "holds the schedule" -> "reads the schedule", 2026-08-10. Holding a
      // schedule is owning it; reading one is advising on it.
      "Alex Builder's hourly construction consulting and owner-side advisory practice in Anytown. Reads bids, reads the schedule, sits on your side of the table.",
  },
};

export default async function AboutPage() {
  const [hasPortrait, rate] = await Promise.all([
    getOverriddenMediaKeys().then((keys) => keys.has(ABOUT_PORTRAIT_KEY)),
    getPublishedRate(),
  ]);
  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "About", url: "/about" },
        ]}
      />

      <SheetHero
        eyebrow={about.heroEyebrow}
        title={about.heroHeadline}
        accent={about.heroAccent}
        image={sheetGrounds.about}
        lede={
          <div className="space-y-5">
            {about.introParagraphs.map((p, i) => (
              <p
                key={i}
                className={i === 0 ? "text-white/90" : "text-white/70"}
              >
                {p}
              </p>
            ))}
          </div>
        }
        actions={
          <>
            <Button asChild variant="primary" size="lg">
              <Link href="/consulting/schedule">
                Book a Time <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="chrome" size="lg">
              <Link href="/consulting">See the Practice</Link>
            </Button>
          </>
        }
        aside={
          <aside className="border border-white/20 bg-black/45">
            <p className="mono-label-xs border-b border-white/15 px-5 py-3 text-white/65">
              EST. 20XX
            </p>
            <div className="flex flex-col items-center gap-4 p-8 text-center">
              {hasPortrait ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={mediaUrl(ABOUT_PORTRAIT_KEY)}
                  alt={`${about.operator.name}, ${about.operator.title}`}
                  width={240}
                  height={240}
                  className="block h-40 w-40 border border-white/30 object-cover"
                />
              ) : about.operator.portrait ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={about.operator.portrait}
                  alt={`${about.operator.name}, ${about.operator.title}`}
                  width={240}
                  height={240}
                  className="block h-40 w-40 border border-white/30 object-cover"
                />
              ) : (
                <LogoMark className="h-32 w-32" />
              )}
              <div>
                <p className="font-display text-2xl text-white">
                  {about.operator.name}
                </p>
                <p className="mono-label-xs mt-1 text-white/60">
                  {about.operator.title}
                </p>
              </div>
              <p className="max-w-xs text-sm text-white/70">
                {about.operator.bio}
              </p>
              <div className="mono-label-xs mt-2 flex flex-col gap-1">
                <a
                  href={`tel:${about.operator.phone.replace(/[^\d+]/g, "")}`}
                  className="text-brand-red hover:underline"
                >
                  {about.operator.phone}
                </a>
                <a
                  href={`mailto:${about.operator.email}`}
                  className="text-brand-red hover:underline"
                >
                  {about.operator.email}
                </a>
              </div>

              {about.operatorLinks.length > 0 ? (
                <div className="mono-label-xs mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-white/65">
                  {about.operatorLinks.map((link, i) => (
                    <span
                      key={link.href}
                      className="inline-flex items-center gap-3"
                    >
                      {i > 0 ? (
                        <span aria-hidden className="opacity-40">
                          ·
                        </span>
                      ) : null}
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="transition-colors hover:text-brand-red hover:opacity-100"
                      >
                        {link.label}
                      </a>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </aside>
        }
      />

      <AtmosphereBand
        image={atmosphereBands.about.image}
        caption={atmosphereBands.about.caption}
      />

      {/* Pillars */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-16">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            HOW WE DIFFER
          </p>

          <div className="grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16 mb-10">
            <h2 className="font-display text-4xl sm:text-5xl">
              THREE
              <br />
              <span className="text-brand-red">PILLARS.</span>
            </h2>
            <p className="text-muted-foreground max-w-xl">
              Most contractors compete on price or on charm. We compete on the
              parts of the job that actually decide whether you&apos;re still
              happy a year from now.
            </p>
          </div>

          <ol className="border-t border-border-strong">
            {about.pillars.map((p) => (
              <li
                key={p.number}
                className="border-b border-border-strong grid gap-y-3 px-4 py-8 sm:px-8 sm:py-10"
              >
                <div className="space-y-3 max-w-2xl">
                  <h3 className="font-display text-2xl sm:text-3xl">
                    {p.title}
                  </h3>
                  <p className="text-base leading-relaxed">{p.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Figures. The licence/insurance spec block that sat here is gone - see
          the note below the grid. */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-16">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            THE NUMBERS
          </p>

          <div className="grid gap-px bg-border-strong border border-border-strong sm:grid-cols-2 lg:grid-cols-4">
            {about.figures.map((f) => (
              <div
                key={f.label}
                className="bg-background p-6 flex flex-col gap-2"
              >
                <p className="mono-label-xs opacity-60">{f.label}</p>
                <p className="font-display text-4xl sm:text-5xl">{f.value}</p>
                <p className="text-sm text-muted-foreground">{f.detail}</p>
              </div>
            ))}
          </div>

          {/*
            Who counted these. One line, under the grid, once - not a
            disclaimer after every statistic.
          */}
          <p className="mt-6 max-w-2xl text-sm text-muted-foreground">
            {about.figuresNote}
          </p>

          {/*
            A LICENSED & INSURED stamp and a LICENSE / JURISDICTION / INSURANCE
            spec list were removed here on 2026-08-09. The spec list was the
            most serious form of the claim on the site: a specific, checkable
            factual assertion ("General liability + workers' comp on file") that
            a client could rely on, with no certificate behind it.

            Nothing replaces it. A different trust badge in the same slot would
            be the same defect wearing new words. This records no position on
            whether a licence is required - that is engagement-specific and a
            question for qualified counsel.
          */}
        </div>
      </section>

      {/* The rate + booking entry point. The figures above are the whole
          argument for it, so this sits directly under them rather than being
          woven into the pillars. Rate is derived from the invoicing engine
          via lib/consulting-terms.ts, so this line cannot drift from the
          invoice. */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-16">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            HIRE THE EXPERIENCE, NOT THE CONTRACTOR
          </p>

          <div className="grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
            <h2 className="font-display text-4xl sm:text-5xl">
              BY THE
              <br />
              <span className="text-brand-red">HOUR.</span>
            </h2>
            <div className="max-w-2xl space-y-5">
              <p className="text-base leading-relaxed">
                Some jobs do not need a general contractor. They need somebody
                on the owner&apos;s side of the table reading the bids, reading
                the schedule, and saying what a change order is actually worth.
                Alex does that by the hour, as a consultant, a coach, or an
                owner&apos;s representative.
              </p>
              <p className="mono-label-xs opacity-70">
                {rate.display} AN HOUR, FLAT &middot; PLUS EXPENSES &middot; NET{" "}
                {NET_TERMS_DAYS}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button asChild variant="outline">
                  <Link href="/consulting">
                    Sheet: Consulting <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
                <Link
                  href="/consulting/rates"
                  className="mono-label text-brand-red underline-offset-4 hover:underline"
                >
                  Rates and terms
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="relative overflow-hidden bg-chrome text-chrome-foreground">
        <div
          aria-hidden
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage: "url(/img/textures/black-gold-marble.webp)",
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        />
        <div className="relative mx-auto flex max-w-[1440px] flex-col gap-6 px-6 py-16 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-display text-3xl sm:text-4xl">
            Ready to put a project on the calendar?
          </p>
          <Button asChild variant="primary" size="lg">
            <Link href="/consulting/schedule">Book a Time →</Link>
          </Button>
        </div>
      </section>
    </>
  );
}
