import type { Metadata } from "next";
import Link from "next/link";

import { BreadcrumbJsonLd } from "@/components/brand/structured-data";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Terms",
  description:
    "Terms of use for the Acme Advisory website. Plain language.",
  alternates: { canonical: "/terms" },
  robots: { index: true, follow: true },
};

/**
 * Moved from "May 14, 2026" on 2026-08-10, because this hotfix changed the
 * operative identity in section 01. Leaving the old date after editing the
 * document is the less accurate option, not the safer one: it tells a reader
 * the text they are looking at is older than it is. This is document revision
 * metadata, not substantive legal language, and nothing else in these terms
 * changed beyond the identity correction already in this branch.
 *
 * Moved again on 2026-08-20 for the same reason: section 05 adds a substantive
 * relationship disclosure about linked destinations, and a date that predates
 * the disclosure tells a reader the document is older than it is.
 */
const LAST_UPDATED = "August 20, 2026";

export default function TermsPage() {
  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Terms", url: "/terms" },
        ]}
      />
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-14">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            TERMS OF USE
          </p>

          <h1 className="font-display text-[clamp(2rem,5vw,4.5rem)] leading-[1.05] tracking-[-0.01em]">
            TERMS.
            <br />
            <span className="text-brand-red">SHORT VERSION.</span>
          </h1>
          <p className="mt-8 max-w-2xl text-lg text-muted-foreground">
            The rules of the road for using this website. Project contracts
            are separate documents you sign with us; nothing on this site is
            a binding offer.
          </p>
          <p className="mt-4 mono-label-xs opacity-60">
            Last updated · {LAST_UPDATED}
          </p>
        </div>
      </section>

      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[920px] px-6 py-12 space-y-12">
          <Block n="01" title="Who we are">
            <p>
              This site is operated by Acme Advisory, based in
              Anytown. Throughout
              these terms, &ldquo;we&rdquo; / &ldquo;us&rdquo; means the
              operator and &ldquo;you&rdquo; means the visitor.
            </p>
          </Block>

          <Block n="02" title="Use of the site">
            <p>
              You may use this site to learn about our services and submit a
              project intake. Don&apos;t use it to scrape, send spam, attempt
              unauthorized access, or impersonate someone else. The form is
              for genuine project inquiries.
            </p>
          </Block>

          {/* ⛔ 03 and 04 described a REMODEL BID PROCESS this practice does not
              run: "Every project is quoted line-item after an on-site walk; the
              contract you sign at quoting time controls" and a section headed
              "Quotes and bookings" offering a "project slot". Retired brand
              copy surviving on an INDEXED LEGAL PAGE, corrected 2026-08-12.
              This practice bills hourly and never quotes; the document that
              governs is the signed engagement letter, which is what the rest of
              the site already says. */}
          <Block n="03" title="No offer of contract">
            <p>
              The published rate, the example line items, and the timelines on
              this site are illustrative. They are not an offer to enter a
              contract. Work begins under a signed engagement letter, and that
              letter is the document that controls.
            </p>
          </Block>

          <Block n="04" title="Inquiries and bookings">
            <p>
              Submitting the intake form, or booking a time, does not create an
              engagement or guarantee we can take the work. We respond within
              one business day with whether we can help and what the next step
              is. Nothing bills until there is an engagement and you have seen
              the estimated hours.
            </p>
          </Block>

          {/* ⛔ A FACTUAL RELATIONSHIP DISCLOSURE, not new contract terms. The
              exposure this closes is a reader assuming that because a
              destination is presented here, this practice stands behind its
              price, its inventory, or its outcome. It does not, and a link that
              reads as an endorsement is how that assumption forms.
              ⛔ Do not add a licence, insurance, bonding, or agency claim to
              this section. An unsupported "Licensed & Insured" line was removed
              from this site on purpose and a "we represent" line would assert an
              agency relationship that does not exist. */}
          <Block n="05" title="Linked destinations">
            <p>
              Linked destinations are separate businesses, platforms,
              brokerages, developments, or third-party websites. Their own
              terms, privacy practices, licenses, pricing, inventory, contracts,
              and controlling documents apply. A link or introduction does not
              guarantee availability, performance, financing, appreciation,
              returns, or acceptance.
            </p>
            <p>
              Any price shown here for a destination comes from that
              destination&apos;s controlling documents and is subject to change.
              Acme Advisory does not control inventory, availability,
              or pricing at any linked destination. If a figure on this site and
              the destination&apos;s own documents disagree, theirs is the one
              that counts.
            </p>
          </Block>

          <Block n="06" title="Intellectual property">
            <p>
              The site design, photographs, and copy are our property or
              used with permission. Don&apos;t republish or reuse them
              without written consent.
            </p>
          </Block>

          <Block n="07" title="No warranty (website)">
            <p>
              We try to keep the site accurate and online, but it&apos;s
              provided &ldquo;as is.&rdquo; If something on the site is
              wrong, the controlling document is your signed engagement
              letter.
            </p>
          </Block>

          <Block n="08" title="Governing law">
            <p>
              These terms are governed by the laws of the state in which the company is registered. Any dispute will be resolved in the state or federal
              courts located in Anytown.
            </p>
          </Block>

          <Block n="09" title="Contact">
            <p>
              Questions about these terms:{" "}
              <a
                href="mailto:hello@example.com"
                className="text-brand-red underline-offset-2 hover:underline"
              >
                hello@example.com
              </a>
              .
            </p>
          </Block>
        </div>
      </section>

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
            Got a project to scope?
          </p>
          <Button asChild variant="primary" size="lg">
            <Link href="/consulting/schedule">Book a Time →</Link>
          </Button>
        </div>
      </section>
    </>
  );
}

function Block({
  n,
  title,
  children,
}: {
  n: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <article className="grid gap-4 sm:grid-cols-[auto_1fr] sm:gap-8 border-b border-border pb-10 last:border-b-0">
      <p className="font-display text-3xl text-brand-red leading-none">
        {n}
      </p>
      <div className="space-y-3">
        <h2 className="font-display text-2xl sm:text-3xl">{title}</h2>
        <div className="space-y-3 text-base leading-relaxed text-foreground/90">
          {children}
        </div>
      </div>
    </article>
  );
}
