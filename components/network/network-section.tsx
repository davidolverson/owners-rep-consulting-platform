import Link from "next/link";
import type * as React from "react";

import { NetworkCard } from "@/components/network/network-card";
import { NETWORK_DISCLOSURE } from "@/lib/network";
import type { PublicNetworkEntry } from "@/lib/queries/network";
import { cn } from "@/lib/utils";

/**
 * The connected-network block: one feature card plus a 2x2 grid.
 *
 * Header copy below is approved wording. Do not reword it here without
 * rewording every other network surface at the same time - a relationship
 * described two ways on one site is two different statements about it.
 */

const EYEBROW = "ALEX'S CONNECTED NETWORK";
const HEADING = "ONE RELATIONSHIP. MORE WAYS FORWARD.";
const LEDE =
  /**
   * ⛔ THIS LEDE MUST NOT ENUMERATE DESTINATIONS.
   *
   * It used to read "...agent growth, and an international opportunity in
   * the coast". On 2026-08-20 three destinations were unpublished in
   * the CMS and this sentence kept advertising them, live, because it is a
   * hardcoded string and unpublishing cannot reach it. A lede that lists the
   * cards below it is a second copy of the publication state, and the second
   * copy is always the one that goes stale.
   *
   * The cards say which destinations exist. This says why they are here.
   */
  "Beyond owner-side construction advice, Alex is connected to businesses and platforms that take you further in real estate, new construction, and investing. Each one below is a separate business with its own terms.";

export function NetworkSection({
  entries,
  className,
}: {
  entries: PublicNetworkEntry[];
  className?: string;
}): React.JSX.Element | null {
  // An empty network section is a heading with nothing under it. The homepage
  // must not advertise a network that has no published destinations: the copy
  // promises "more ways forward" and the visitor would be handed none.
  if (entries.length === 0) return null;

  // No fabricated feature. If nobody has been marked featured, every entry
  // renders in the grid rather than one of them being promoted by position.
  const featured = entries.find((entry) => entry.featured) ?? null;
  const gridEntries = featured
    ? entries.filter((entry) => entry !== featured)
    : entries;

  return (
    <section
      className={cn("border-b border-border bg-background py-16 sm:py-20", className)}
      aria-labelledby="network-section-heading"
    >
      <div className="mx-auto max-w-[1440px] px-6">
        <header className="mb-10 max-w-3xl">
          <p className="mono-label-xs mb-3 text-brand-red">{EYEBROW}</p>
          <h2
            id="network-section-heading"
            className="font-display text-3xl tracking-tight sm:text-4xl"
          >
            {HEADING}
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            {LEDE}
          </p>
        </header>

        {featured ? (
          <div className="mb-8">
            <NetworkCard
              entry={featured}
              placement="home_feature"
              variant="feature"
            />
          </div>
        ) : null}

        {gridEntries.length > 0 ? (
          <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
            {gridEntries.map((entry) => (
              <NetworkCard
                key={entry.key}
                entry={entry}
                placement="home_grid"
                variant="grid"
              />
            ))}
          </div>
        ) : null}

        {/*
          The disclosure is body text, not fine print. It is the sentence that
          separates a link from an endorsement, so it is set at the same size
          and contrast as the rest of the section's secondary copy - dimming it
          to opacity-50 would be publishing a disclosure nobody can read.
        */}
        <div className="mt-12 flex flex-col gap-4 border-t border-border pt-6 sm:flex-row sm:items-start sm:justify-between">
          <p className="max-w-3xl text-xs leading-relaxed text-muted-foreground">
            {NETWORK_DISCLOSURE}
          </p>
          <Link
            href="/network"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.12em] text-brand-red transition-colors hover:text-brand-red-strong"
          >
            See the full network →
          </Link>
        </div>
      </div>
    </section>
  );
}
