import type { Metadata } from "next";
import Link from "next/link";

import { SheetHero } from "@/components/marketing/sheet-hero";
import { NetworkCard } from "@/components/network/network-card";
import { Button } from "@/components/ui/button";
import { jsonLdScript } from "@/lib/json-ld";
import {
  NETWORK_DISCLOSURE,
  NETWORK_DISPLAY_NAMES,
  type NetworkKey,
} from "@/lib/network";
import {
  getPublishedNetworkEntries,
  type PublicNetworkEntry,
} from "@/lib/queries/network";

/**
 * ⛔ force-dynamic is load-bearing on every page in this repo that reads the
 * database, and this page reads `network_entries`. `DATABASE_URL` is
 * unreachable during `docker build`, and `getPublishedNetworkEntries` catches
 * and returns [] by design - so a prerendered build would bake "the network is
 * not published yet" into the HTML permanently, and the result is byte-for-byte
 * indistinguishable from a migration that never ran. Check the build route
 * table: /network must be an `ƒ`, never `○` or `●`.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  /*
    The metadata is written the same way the page copy is: these are CONNECTED
    destinations, not holdings. "Owner", "partner", "our developments" and
    "we represent" are all one word away and all false, and a meta description
    is the surface a reader sees before any disclosure on the page can reach
    them.
  */
  title: "The Builder Network",
  description:
    "Connected destinations Alex points people toward for real estate, new construction, and investing. Each one is a separate business with its own terms.",
  alternates: { canonical: "/network" },
  openGraph: {
    title: "The Builder Network - Acme Advisory",
    description:
      "Connected destinations Alex points people toward for real estate, new construction, and investing. Each one is a separate business with its own terms.",
  },
};

/**
 * The relationship map, as a table rather than a node diagram.
 *
 * A decorative graph of circles and lines is unreadable to a screen reader and
 * unreadable on a phone, and the thing a visitor actually arrives with is a
 * need, not a curiosity about topology. Two columns answer the real question:
 * "I want X, where do I go". Hard-coded on purpose - this is the site's own
 * routing statement, not a claim about anybody else's business, so it does not
 * belong in a CMS field somebody could turn into a promise.
 */
/**
 * ⛔ EVERY ROW EXCEPT THE FIRST IS KEYED, AND FILTERED BY PUBLICATION.
 *
 * This was a flat hardcoded list. On 2026-08-20 three destinations were
 * unpublished in the CMS and this table kept routing people to all six, live,
 * because a hardcoded list cannot hear an unpublish. That is the same defect
 * in two other places at once (the section lede and the footer), which is
 * what makes it worth fixing structurally rather than by editing strings:
 * a duplicate of the publication state always goes stale, and it goes stale
 * pointing AT somebody else's business.
 *
 * `key: null` is the practice itself, which is always available and is not a
 * network destination at all.
 */
const NETWORK_MAP: readonly {
  need: string;
  destination: string;
  key: NetworkKey | null;
}[] = [
  {
    need: "Construction consulting",
    destination: "Acme Advisory",
    key: null,
  },
  {
    need: "International real estate",
    destination:
      "Example Resort official project information plus Alex introduction",
    key: "partner-resort",
  },
  {
    need: "Luxury the state new construction",
    destination: "Example Homes",
    key: "partner-homes",
  },
  {
    need: "Buy, sell, invest, relocate in the state",
    destination: "Example Platform",
    key: "partner-platform",
  },
  {
    need: "Agent career and partner programs",
    destination: "Example Network",
    key: "partner-network",
  },
  {
    need: "Construction and renovation",
    destination: "Acme Construction",
    key: "partner-builder",
  },
  {
    need: "Buy or sell around Chester",
    destination: "Example Realty",
    key: "partner-brokerage",
  },
  {
    need: "A proposed Southport neighborhood",
    destination: "Example Community",
    key: "partner-community",
  },
];

/**
 * An ItemList of the published destinations, and nothing else.
 *
 * WHAT IS DELIBERATELY ABSENT, AND WHY
 * No `subOrganization` and no `sameAs`: both assert that these businesses are
 * part of, or are alternate identities of, Acme Advisory. Neither is
 * true. No `Product` and no `Offer`, and no price anywhere in here even when
 * the CMS has a publishable one - an `Offer` is a machine-readable statement
 * that THIS site sells that thing, which is the single most expensive false
 * claim available on this page. Structured data is the surface nobody
 * eyeballs, so the restraint has to be written down rather than remembered.
 *
 * The name comes from NETWORK_DISPLAY_NAMES rather than the CMS title. A
 * business's own name is a fact; the CMS title is marketing copy that can be
 * edited without review, and this is the one place an edit would never be seen.
 */
function NetworkItemListJsonLd({
  entries,
}: {
  entries: readonly PublicNetworkEntry[];
}) {
  return (
    <script
      type="application/ld+json"
      /*
        jsonLdScript, never JSON.stringify. See lib/json-ld.ts: stringify does
        not escape `<`, so a value containing `</script>` closes the element
        early and whatever follows executes.
      */
      dangerouslySetInnerHTML={{
        __html: jsonLdScript({
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "The Builder Network",
          numberOfItems: entries.length,
          itemListElement: entries.map((entry, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: NETWORK_DISPLAY_NAMES[entry.key],
            url: entry.externalUrl,
          })),
        }),
      }}
    />
  );
}

export default async function NetworkHubPage() {
  const entries = await getPublishedNetworkEntries();
  const featured = entries.find((entry) => entry.featured) ?? null;

  /**
   * The map routes people only to destinations that are actually published.
   *
   * `key: null` is Acme Advisory itself and always survives the
   * filter - the practice is not a network destination and is not subject to
   * anybody's publication state.
   */
  const publishedKeys = new Set(entries.map((entry) => entry.key));
  const visibleMap = NETWORK_MAP.filter(
    (row) => row.key === null || publishedKeys.has(row.key),
  );

  return (
    <>
      {entries.length > 0 ? <NetworkItemListJsonLd entries={entries} /> : null}

      <SheetHero
        eyebrow="THE CONNECTED NETWORK"
        title="THE NETWORK BEHIND THE ADVICE."
        lede="Acme Advisory is where you hire Alex for owner-side advice. These connected destinations help you take the next step. Each one is a separate business with its own terms."
      />

      {entries.length === 0 ? (
        /*
          THE EMPTY STATE IS A SENTENCE, NOT A 404.
          A deploy that lands before its migration, or a Postgres blip, makes
          getPublishedNetworkEntries return [] - the query layer catches by
          design. Returning notFound() here would turn a transient data
          condition into a permanent-looking dead route in a crawler's index
          and in a visitor's memory. Equally, the map table, the cards and the
          Ask Alex CTA are all deliberately withheld: the table names
          destinations, and routing somebody to an intake for a network that
          currently publishes nothing collects a lead that nobody can act on.
        */
        <section className="border-b border-border-strong bg-surface">
          <div className="mx-auto max-w-[1440px] px-6 py-20">
            <p className="max-w-2xl text-lg text-muted-foreground">
              The network is not published yet. Check back, or reach Alex
              through the consulting practice in the meantime.
            </p>
          </div>
        </section>
      ) : (
        <>
          {featured ? (
            <section className="border-b border-border-strong">
              <div className="mx-auto max-w-[1440px] px-6 py-20">
                <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
                  FEATURED DESTINATION
                </p>
                <h2 className="sr-only">Featured destination</h2>
                {/*
                  Rendered only when the CMS actually flags a row as featured.
                  Falling back to entries[0] would put a destination in the
                  hero slot that nobody chose to put there, and "featured"
                  reads as an endorsement.
                */}
                <NetworkCard
                  entry={featured}
                  placement="network_hub"
                  variant="feature"
                />
              </div>
            </section>
          ) : null}

          {/* The relationship map */}
          <section className="border-b border-border-strong bg-surface">
            <div className="mx-auto max-w-[1440px] px-6 py-20">
              <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
                THE NETWORK MAP
              </p>
              <h2 className="mb-10 font-display text-[clamp(1.75rem,3.5vw,3rem)]">
                Start with what you need.
              </h2>

              {/*
                The table scrolls inside this box rather than pushing the page
                sideways. A wide table with no scroll container is how a phone
                ends up with a horizontally scrolling body, which breaks every
                other section on the page and not just this one.
              */}
              <div className="overflow-x-auto border border-border-strong bg-background">
                <table className="w-full min-w-[34rem] border-collapse text-left">
                  <caption className="sr-only">
                    What you need, and the destination in the Builder Network
                    that handles it
                  </caption>
                  <thead>
                    <tr className="border-b border-border-strong">
                      <th
                        scope="col"
                        className="mono-label-xs px-4 py-4 text-muted-foreground sm:px-6"
                      >
                        Need
                      </th>
                      <th
                        scope="col"
                        className="mono-label-xs px-4 py-4 text-muted-foreground sm:px-6"
                      >
                        Destination
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMap.map((row) => (
                      <tr key={row.need} className="border-b border-border">
                        <th
                          scope="row"
                          className="px-4 py-5 align-top text-sm font-normal text-foreground sm:px-6"
                        >
                          {row.need}
                        </th>
                        <td className="px-4 py-5 align-top text-sm text-muted-foreground sm:px-6">
                          {row.destination}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Every destination, in full */}
          <section className="border-b border-border-strong">
            <div className="mx-auto max-w-[1440px] px-6 py-20">
              <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
                THE DESTINATIONS
              </p>
              <h2 className="sr-only">The destinations</h2>
              {/*
                The featured row repeats here on purpose. The feature card is a
                short pitch; this grid carries the fuller copy and the
                relationship label, and a reader who scrolled past the hero
                slot should not have to scroll back up to find the one
                destination that is missing from the list.
              */}
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {entries.map((entry) => (
                  <NetworkCard
                    key={entry.key}
                    entry={entry}
                    placement="network_hub"
                    variant="grid"
                  />
                ))}
              </div>
            </div>
          </section>

          {/* The disclosure */}
          <section className="border-b border-border-strong bg-surface">
            <div className="mx-auto max-w-[1440px] px-6 py-14">
              {/*
                Readable text with its own label, not footer print.
                A disclosure set in 10px grey at the bottom of a page is
                evidence that it was written to be filed rather than read, and
                that is the reading a regulator gives it too. Same wording on
                every network surface - see NETWORK_DISCLOSURE. Do not reword
                it here.
              */}
              <div className="border border-border-strong bg-background p-6 sm:p-10">
                <h2 className="mono-label text-brand-red">
                  ABOUT THESE RELATIONSHIPS
                </h2>
                <p className="mt-4 max-w-4xl text-sm leading-relaxed text-foreground sm:text-base">
                  {NETWORK_DISCLOSURE}
                </p>
              </div>
            </div>
          </section>

          {/* Ask Alex */}
          <section className="border-b border-border-strong">
            <div className="mx-auto max-w-[1440px] px-6 py-20">
              <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
                ASK ALEX
              </p>
              <h2 className="max-w-3xl font-display text-[clamp(1.75rem,3.5vw,3rem)]">
                NOT SURE WHICH DOOR TO OPEN?
              </h2>
              <p className="mt-6 max-w-3xl text-lg text-muted-foreground">
                Tell Alex what you are trying to accomplish. Your request will
                be routed to the right destination, or he will tell you plainly
                when the network is not the right fit.
              </p>
              <div className="mt-8">
                <Button asChild variant="primary" size="lg">
                  <Link href="/network/inquiry">Ask Alex &rarr;</Link>
                </Button>
              </div>
            </div>
          </section>
        </>
      )}
    </>
  );
}
