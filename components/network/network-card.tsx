import Image from "next/image";
import Link from "next/link";
import type * as React from "react";

import { TrackedExternalLink } from "@/components/network/tracked-external-link";
import type { NetworkPlacement } from "@/lib/network";
import type { PublicNetworkEntry } from "@/lib/queries/network";
import { cn } from "@/lib/utils";

/**
 * One connected destination, rendered from the CMS row and nothing else.
 *
 * Every string on this card comes from `entry`. There is no fallback copy, no
 * "Learn more" default and no invented descriptor: a destination is somebody
 * else's business, and a sentence this component made up about it would be a
 * claim the site cannot support.
 */

/**
 * Both media branches use the SAME aspect box.
 *
 * An editor clearing an image is a content edit, not a layout decision. If the
 * placeholder collapsed to its text height, adding or removing a photo would
 * reflow the whole grid under it and charge the homepage the layout shift.
 */
const MEDIA_ASPECT: Record<"feature" | "grid", string> = {
  /**
   * ⛔ THE FEATURED BOX RELEASES ITS ASPECT AT `lg`, AND THAT IS THE FIX.
   *
   * The featured card is a 7/5 grid. Grid children stretch, so the text panel
   * is always exactly as tall as the row - but the media held `aspect-[4/3]`
   * at every width, so as soon as the panel's copy ran taller than 4:3 the
   * image stopped reaching the bottom of its own column and the card read as
   * lopsided on desktop. Reported from a real desktop walk-in on 2026-08-20.
   *
   * Below `lg` the card is a single column and the aspect is doing real work:
   * it is what reserves the space so adding or clearing a photo does not
   * reflow the page. So the ratio stays on mobile and yields to `h-full` only
   * where a sibling column exists to set the height. `min-h` is the floor for
   * the opposite case - a very short panel would otherwise collapse the row.
   */
  feature: "aspect-[4/3] lg:aspect-auto lg:h-full lg:min-h-[26rem]",
  grid: "aspect-[3/2]",
};

const MEDIA_SIZES: Record<"feature" | "grid", string> = {
  feature: "(min-width: 1024px) 58vw, 100vw",
  grid: "(min-width: 768px) 50vw, 100vw",
};

/** Initials for the no-photo placeholder. Decorative only - see below. */
function destinationInitials(title: string): string {
  const initials = title
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => /^[A-Za-z0-9]/.test(word))
    .map((word) => word.slice(0, 1).toUpperCase())
    .join("");

  return initials.slice(0, 2);
}

function NetworkCardMedia({
  entry,
  variant,
}: {
  entry: PublicNetworkEntry;
  variant: "feature" | "grid";
}): React.JSX.Element {
  const aspect = MEDIA_ASPECT[variant];

  if (entry.imageKey) {
    return (
      <div
        className={cn(
          "relative w-full overflow-hidden border-b border-border bg-surface lg:border-b-0",
          aspect,
        )}
      >
        <Image
          src={`/api/media/${entry.imageKey}`}
          alt={entry.imageAlt ?? ""}
          fill
          sizes={MEDIA_SIZES[variant]}
          className="img-settle object-cover object-center"
        />
      </div>
    );
  }

  return (
    <div
      // aria-hidden because the title is already text beside it. Announcing
      // two letters that are only a stand-in for a missing photo adds a second
      // reading of the same destination with less information in it.
      aria-hidden
      className={cn(
        "relative flex w-full items-center justify-center overflow-hidden border-b border-border bg-chrome lg:border-b-0",
        aspect,
      )}
    >
      <span className="font-display text-4xl tracking-[0.22em] text-brand-red sm:text-5xl">
        {destinationInitials(entry.title)}
      </span>
    </div>
  );
}

export function NetworkCard({
  entry,
  placement,
  variant,
}: {
  entry: PublicNetworkEntry;
  placement: NetworkPlacement;
  variant: "feature" | "grid";
}): React.JSX.Element {
  const media = <NetworkCardMedia entry={entry} variant={variant} />;

  const body = (
    <>
      <div className="space-y-2">
        <p className="mono-label-xs text-brand-red">{entry.eyebrow}</p>
        <p className="mono-label-xs text-muted-foreground">
          {entry.relationshipLabel}
        </p>
      </div>

      <h3
        className={cn(
          "font-display tracking-tight",
          variant === "feature" ? "text-3xl sm:text-4xl" : "text-2xl",
        )}
      >
        {entry.title}
      </h3>

      {entry.locationLabel ? (
        <p className="mono-label-xs text-muted-foreground">
          {entry.locationLabel}
        </p>
      ) : null}

      <p className="text-sm leading-relaxed text-muted-foreground">
        {entry.summary}
      </p>

      {/*
        Price and its qualification are one unit, in readable text, above the
        buttons. An unqualified figure is a price claim: "from $X" with the
        conditions parked in a tooltip, in 10px grey, or below the CTA is a
        number the visitor acts on before they can read what it depends on.
      */}
      {entry.priceLabel ? (
        <div className="border-l-2 border-brand-red pl-4">
          <p className="font-display text-2xl text-foreground">
            {entry.priceLabel}
          </p>
          {entry.priceQualification ? (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {entry.priceQualification}
            </p>
          ) : null}
        </div>
      ) : null}

      {entry.disclosure ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {entry.disclosure}
        </p>
      ) : null}

      {/*
        ⛔ `mt-auto` is load-bearing, not cosmetic.

        The card is a flex column with a `flex-1` body, so the CARDS in a row
        are already equal height - but the buttons inside them were not. A
        one-line title next to a two-line title put the two CTA rows at
        different heights, which is what makes a tidy grid look uneven. This
        pushes the actions to the bottom of whatever height the card settles
        at, so every button in a row shares one baseline.
      */}
      <div className="mt-auto flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
        <TrackedExternalLink
          href={entry.externalUrl}
          destinationKey={entry.key}
          placement={placement}
          ctaType="external"
          className="inline-flex min-h-[44px] items-center justify-center gap-2 border border-brand-red bg-brand-red px-5 font-mono text-xs font-medium uppercase tracking-[0.12em] text-primary-foreground transition-colors hover:border-brand-red-strong hover:bg-brand-red-strong"
        >
          {entry.primaryCtaLabel}
        </TrackedExternalLink>

        {entry.secondaryCtaEnabled ? (
          // The visible label stays "Ask Alex" on every card, so the
          // accessible name has to name the destination. Five links called
          // "Ask Alex" on one page is a links list where every entry reads
          // the same and none of them says where it goes.
          <Link
            href={`/network/inquiry?destination=${entry.key}`}
            aria-label={`Ask Alex about ${entry.title}`}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 border border-border-strong px-5 font-mono text-xs font-medium uppercase tracking-[0.12em] text-foreground transition-colors hover:border-brand-red hover:text-brand-red"
          >
            Ask Alex
          </Link>
        ) : null}
      </div>
    </>
  );

  if (variant === "feature") {
    return (
      <article className="group border border-border bg-surface">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/*
            Media is first in the DOM, so the single-column mobile read is
            photo, then words, then price, then buttons - the same order the
            desktop eye takes across the 7/5 split.
          */}
          <div className="lg:col-span-7 lg:h-full">{media}</div>
          <div className="flex flex-col gap-4 border-t border-border p-6 sm:p-8 lg:col-span-5 lg:border-l lg:border-t-0">
            {body}
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="group flex h-full flex-col border border-border bg-surface">
      {media}
      <div className="flex flex-1 flex-col gap-4 p-6">{body}</div>
    </article>
  );
}
