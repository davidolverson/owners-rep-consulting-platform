import { jsonLdScript } from "@/lib/json-ld";
import { getPublishedTestimonials } from "@/lib/queries/testimonials";

const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "https://example.com";

function Stars({ rating }: { rating: number }) {
  const full = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span
      className="mono-label-xs text-brand-red tracking-[0.2em]"
      aria-label={`${full} out of 5`}
    >
      {"★".repeat(full)}
      <span className="opacity-30">{"★".repeat(5 - full)}</span>
    </span>
  );
}

/**
 * Homepage social-proof section. Reads published testimonials from the DB
 * (managed by the owner at /admin/testimonials). Renders nothing until at least
 * one is published — so the live site never shows invented praise. Emits
 * schema.org Review markup tied to the business when quotes exist.
 */
export async function Testimonials() {
  const items = await getPublishedTestimonials();
  if (items.length === 0) return null;

  const reviewJsonLd = {
    "@context": "https://schema.org",
    "@type": "ProfessionalService",
    "@id": `${SITE_URL}#org`,
    review: items.map((t) => ({
      "@type": "Review",
      reviewBody: t.quote,
      author: { "@type": "Person", name: t.author },
      ...(t.rating
        ? {
            reviewRating: {
              "@type": "Rating",
              ratingValue: t.rating,
              bestRating: 5,
            },
          }
        : {}),
    })),
  };

  return (
    <section className="border-b border-border-strong bg-surface">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(reviewJsonLd) }}
      />
      <div className="mx-auto max-w-[1440px] px-6 py-20 sm:py-24">
        <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
          WHAT CLIENTS SAY
        </p>

        <div className="mb-12 grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
          <h2 className="font-display text-[clamp(2rem,4vw,3.5rem)] leading-[1.05] tracking-tight">
            IN THEIR
            <br />
            <span className="text-brand-red">WORDS.</span>
          </h2>
          <p className="max-w-2xl self-end text-lg text-muted-foreground">
            Clients and the professionals who refer them — in their own words.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {items.map((t) => (
            <figure
              key={t.id}
              className="group flex flex-col border border-border-strong bg-background p-6 transition-colors hover:border-brand-red/50"
            >
              <span
                aria-hidden
                className="mb-4 block h-px w-10 bg-brand-red transition-all group-hover:w-16"
              />
              {t.rating ? <Stars rating={t.rating} /> : null}
              <blockquote className="mt-4 flex-1 text-base leading-relaxed text-foreground/90">
                &ldquo;{t.quote}&rdquo;
              </blockquote>
              <figcaption className="mt-6 border-t border-border pt-4">
                <span className="block font-display text-lg">{t.author}</span>
                {t.role || t.location ? (
                  <span className="mono-label-xs opacity-60">
                    {[t.role, t.location].filter(Boolean).join(" · ")}
                  </span>
                ) : null}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
