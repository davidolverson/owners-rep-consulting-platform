/**
 * Schema.org structured data. Renders as a single <script type="application/ld+json">
 * block. Google reads this to populate Knowledge Graph + Rich Results.
 *
 * Three helpers:
 *   - <LocalBusinessJsonLd /> — sitewide, drop into the root layout
 *   - <FaqJsonLd items={...} /> — page-specific, used on /consulting/rates
 *     and /consulting/[slug]
 *   - <BreadcrumbJsonLd crumbs={...} /> — page-specific
 */

import { contact } from "@/lib/contact";
import { jsonLdScript } from "@/lib/json-ld";

const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "https://example.com";

/**
 * The parent organization node (Acme Advisory). Deliberately
 * thin: the actual practice details (rate, offer, specialties) live on
 * ConsultingPracticeJsonLd in components/marketing/consulting-json-ld.tsx,
 * which references this node's @id as its parentOrganization. This used to
 * describe a home-remodeling/house-flipping contractor with a 6-service
 * offer catalog -- that was the parent repo's business, removed from this
 * site 2026-08-05. Do not reintroduce remodel-catalog claims here.
 */
export function LocalBusinessJsonLd() {
  const data = {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    "@id": `${SITE_URL}#org`,
    name: "Acme Advisory",
    description:
      "Alex Builder's hourly construction consulting and owner's-representative practice in Anytown.",
    url: SITE_URL,
    logo: `${SITE_URL}/icon.svg`,
    telephone: contact.phoneTel,
    email: contact.email,
    address: {
      "@type": "PostalAddress",
      addressLocality: "Anytown",
      addressRegion: "ST",
      addressCountry: "US",
    },
    /**
     * `areaServed` listed eight the surrounding region jurisdictions here and was
     * REMOVED on 2026-08-09. It asserted a regional service boundary to search
     * engines - the same claim the homepage service-area map was making
     * visually, in the one form no reviewer reads during a normal check.
     *
     * The property is omitted rather than replaced. This is a risk-reduction
     * change: it withdraws an unsupported restriction and states nothing new
     * in its place. The positive statement of geographic availability is
     * a separate business decision, not made here.
     *
     * The Anytown `PostalAddress` above is deliberately KEPT. Correcting a
     * false service area by deleting the real address would trade one false
     * impression for another.
     */
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdScript(data) }}
    />
  );
}

export type FaqItem = { question: string; answer: string };

export function FaqJsonLd({ items }: { items: FaqItem[] }) {
  const data = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdScript(data) }}
    />
  );
}

/**
 * BreadcrumbList structured data. Tells Google "this page lives here in the
 * hierarchy" so SERPs show "example.com › Consulting › Rate &
 * Terms" instead of a raw URL. Pass crumbs as ordered top-down.
 *
 *   <BreadcrumbJsonLd crumbs={[
 *     { name: "Home", url: "/" },
 *     { name: "Consulting", url: "/consulting" },
 *     { name: "Rate & Terms", url: "/consulting/rates" },
 *   ]} />
 *
 * Last crumb is the current page. URLs are joined to SITE_URL automatically.
 */
export type Crumb = { name: string; url: string };

export function BreadcrumbJsonLd({ crumbs }: { crumbs: Crumb[] }) {
  const data = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: c.url.startsWith("http") ? c.url : `${SITE_URL}${c.url}`,
    })),
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: jsonLdScript(data) }}
    />
  );
}
