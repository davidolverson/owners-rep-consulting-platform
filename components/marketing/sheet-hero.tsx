import Image from "next/image";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Shared interior marketing hero.
 *
 * ⚠️ THE SPEC IN THIS DOCSTRING CHANGED ON 2026-08-13, AND THAT IS THE POINT OF
 * WRITING IT DOWN. It used to read "homepage keeps its full-bleed photo
 * treatment; every other marketing sheet uses this restrained billboard". That
 * split was deliberate and it stopped being right once the homepage was matched
 * to Homepage Asset Pack v2: you left a cinematic photographic hero and landed
 * on a flat black box, on every single interior page, and the funnel read as
 * two sites rather than one.
 *
 * So the interior hero now carries the same construction as the homepage - a
 * full-bleed ground, the same two gradient scrims, light type over dark - at a
 * lower intensity, because these pages are read rather than looked at.
 *
 * ⛔ `leading-[1.05]` ON THE H1 IS LOAD-BEARING. tests/brand-consistency.test.ts
 * asserts it here AND on every page that renders a heading, precisely so the
 * sheets cannot drift apart from the homepage again. Changing it here silently
 * changes eleven pages.
 *
 * Pass a reviewed photograph via `image` (see lib/marketing-imagery.ts). The
 * marble texture remains the safe default when a sheet has no earned photo.
 */
export function SheetHero({
  eyebrow,
  title,
  accent,
  lede,
  actions,
  aside,
  image = "/img/textures/black-gold-marble.webp",
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  /** Second line / accent fragment rendered in brand gold. */
  accent?: ReactNode;
  lede?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
  /** Ground for the hero. Must be a reviewed asset - see public-claims.test.ts. */
  image?: string;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "relative isolate overflow-hidden border-b border-border-strong bg-chrome text-chrome-foreground",
        "min-h-[max(340px,42vh)]",
        className,
      )}
    >
      <Image
        src={image}
        alt=""
        fill
        priority
        sizes="100vw"
        className="img-settle object-cover object-center opacity-70"
      />
      {/*
        The same two scrims as the homepage hero, in the same order: one across
        to hold the left-hand type, one up from the floor so the section border
        does not land on a bright patch. Slightly heavier than the homepage so
        bright renovation photos still leave the Cormorant headline legible.
      */}
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-black/92 via-black/72 to-black/40"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/40"
      />

      <div className="relative mx-auto flex min-h-[max(340px,42vh)] max-w-[1440px] flex-col justify-center px-6 py-16 sm:py-20">
        <p className="mono-label-xs mb-6 text-brand-red reveal sm:mb-8">{eyebrow}</p>
        <div
          className={cn(
            "grid gap-10 reveal reveal-delay-1",
            aside ? "lg:grid-cols-[1.4fr_1fr] lg:items-end lg:gap-16" : "",
          )}
        >
          <div>
            <h1 className="font-display text-[clamp(2.15rem,5.2vw,4.75rem)] leading-[1.05] tracking-[-0.01em] text-white">
              {title}
              {accent ? (
                <>
                  <br />
                  <span className="text-brand-red">{accent}</span>
                </>
              ) : null}
            </h1>
            {lede ? (
              <div className="mt-6 max-w-2xl font-serif text-lg leading-relaxed text-white/80 sm:mt-8 sm:text-xl">
                {lede}
              </div>
            ) : null}
            {actions ? (
              <div className="mt-8 flex flex-wrap items-center gap-3">{actions}</div>
            ) : null}
          </div>
          {aside ? <div>{aside}</div> : null}
        </div>
      </div>
    </section>
  );
}
