/**
 * Structured data for the /consulting section.
 *
 * Kept beside the section rather than folded into components/brand/structured-data.tsx
 * so the seven existing callers of ServiceJsonLd cannot regress. Same emitter
 * shape: a plain function returning one <script type="application/ld+json">.
 *
 * WHAT IS DELIBERATELY ABSENT
 * No AggregateRating, no Review, no award or credential node. There are no real
 * reviews and no license number on file, and inventing schema is inventing
 * claims, just in a format only a crawler reads.
 */

import { about } from "@/lib/about";
import { contact } from "@/lib/contact";
import { jsonLdScript } from "@/lib/json-ld";

const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "https://example.com";

/** Stable @id so the Person node deduplicates wherever it is rendered twice. */
export const PERSON_ID = `${SITE_URL}/about#alex`;
/** Stable @id for the consulting practice, referenced as the provider below. */
export const PRACTICE_ID = `${SITE_URL}/consulting#practice`;

/**
 * `AREA_SERVED` listed four the surrounding region jurisdictions and was REMOVED on
 * 2026-08-09, along with both `areaServed` properties that used it. It
 * asserted a regional service boundary to search engines.
 *
 * Omitted rather than replaced: this is a risk-reduction change that withdraws
 * an unsupported restriction and states nothing new in its place. The Anytown
 * `PostalAddress` below is deliberately kept.
 */

function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdScript(data) }}
    />
  );
}

/**
 * The consulting practice itself, with a machine-readable hourly rate.
 * Publishing the rate in schema is the crawler-side version of publishing it on
 * the page: most owner's-rep firms publish neither.
 */
export function ConsultingPracticeJsonLd({
  hourlyRate,
}: {
  /** Bare decimal string, e.g. "350.00". A string keeps it exact. */
  hourlyRate: string;
}) {
  return (
    <JsonLd
      data={{
        "@context": "https://schema.org",
        "@type": "ProfessionalService",
        "@id": PRACTICE_ID,
        name: "Acme Advisory Consulting",
        description:
          "Hourly construction consulting, coaching, and owner-side project oversight support in Anytown.",
        url: `${SITE_URL}/consulting`,
        telephone: contact.phoneTel,
        email: contact.email,
        parentOrganization: { "@id": `${SITE_URL}#org` },
        founder: { "@id": PERSON_ID },
        employee: { "@id": PERSON_ID },
        address: {
          "@type": "PostalAddress",
          addressLocality: "Anytown",
          addressRegion: "ST",
          addressCountry: "US",
        },
        /**
         * `knowsAbout` is topic knowledge, not an offer, and Alex genuinely
         * knows about construction project management. It is still reworded on
         * 2026-08-10, because this is structured data on a services page: a
         * machine reading "Construction Project Management" next to the offers
         * has no way to tell knowledge from availability, and structured data
         * is precisely the surface nobody reviews. The topics stay truthful and
         * are stated in owner-side terms.
         */
        knowsAbout: [
          "Owner-Side Project Oversight",
          "Construction Schedule Review",
          "Bid Leveling",
          "Construction Consulting",
          "Change Order Review",
          "Draw Review",
        ],
        makesOffer: {
          "@type": "Offer",
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: hourlyRate,
            priceCurrency: "USD",
            unitCode: "HUR",
          },
        },
      }}
    />
  );
}

/**
 * Alex as an entity. Every claim here is already published on /about and
 * backed by the two real profile links in lib/about.ts.
 */
export function PersonJsonLd() {
  return (
    <JsonLd
      data={{
        "@context": "https://schema.org",
        "@type": "Person",
        "@id": PERSON_ID,
        name: about.operator.name,
        jobTitle: about.operator.title,
        description: about.operator.bio,
        telephone: contact.phoneTel,
        email: contact.email,
        url: `${SITE_URL}/about`,
        worksFor: { "@id": `${SITE_URL}#org` },
        sameAs: about.operatorLinks.map((l) => l.href),
      }}
    />
  );
}

/**
 * One consulting service sheet. Mirrors ServiceJsonLd but names the practice as
 * the provider and carries the exact hourly rate instead of a price range.
 */
export function ConsultingServiceJsonLd({
  name,
  description,
  url,
  imageUrl,
  hourlyRate,
}: {
  name: string;
  description: string;
  url: string;
  imageUrl?: string;
  /** Bare decimal string, e.g. "350.00". A string keeps it exact. */
  hourlyRate: string;
}) {
  return (
    <JsonLd
      data={{
        "@context": "https://schema.org",
        "@type": "Service",
        name,
        description,
        serviceType: name,
        url,
        image: imageUrl,
        provider: { "@id": PRACTICE_ID },
        offers: {
          "@type": "Offer",
          priceSpecification: {
            "@type": "UnitPriceSpecification",
            price: hourlyRate,
            priceCurrency: "USD",
            unitCode: "HUR",
          },
        },
      }}
    />
  );
}
