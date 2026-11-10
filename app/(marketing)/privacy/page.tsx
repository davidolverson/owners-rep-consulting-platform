import type { Metadata } from "next";
import Link from "next/link";

import { BreadcrumbJsonLd } from "@/components/brand/structured-data";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    // Two forms collect a phone number and a consent tick, not one: the
    // consulting inquiry and the booking flow. Naming only one of them on a
    // privacy page understates what is collected.
    "How Acme Advisory handles the information you send through the inquiry and booking forms. Plain language, no dark patterns.",
  alternates: { canonical: "/privacy" },
  robots: { index: true, follow: true },
};

/**
 * Moved from "August 2, 2026" on 2026-08-10: this hotfix changed ENTITY, which
 * is the operative identity throughout this document. Revision metadata only -
 * no policy wording changed beyond that identity correction.
 *
 * Moved again on 2026-08-20: section 03 names a NEW purpose (network
 * enquiries). A reader who checks the date to decide whether they have already
 * read the current policy would have been told the document was ten days
 * older than the purpose it now discloses.
 */
const LAST_UPDATED = "August 20, 2026";

/**
 * Named explicitly because the calls-and-texts disclosure has to identify who
 * is asking. Must stay the same entity as the one in the consent checkbox
 * (`components/leads/phone-consent.tsx`), on /terms, and in the footer.
 */
const ENTITY = "Acme Advisory";

export default function PrivacyPage() {
  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Privacy", url: "/privacy" },
        ]}
      />
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-14">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            PRIVACY POLICY
          </p>

          <h1 className="font-display text-[clamp(2rem,5vw,4.5rem)] leading-[1.05] tracking-[-0.01em]">
            PRIVACY.
            <br />
            <span className="text-brand-red">PLAIN-SPOKEN.</span>
          </h1>
          <p className="mt-8 max-w-2xl text-lg text-muted-foreground">
            What we collect, why we collect it, and what we don&apos;t do with
            it. No legal-cosplay font sizes, no buried clauses.
          </p>
          <p className="mt-4 mono-label-xs opacity-60">
            Last updated · {LAST_UPDATED}
          </p>
        </div>
      </section>

      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[920px] px-6 py-12 space-y-12">
          <Block n="01" title="What we collect">
            <p>
              When you submit the consulting inquiry or booking form, we collect
              your name, email, phone, project address or general location, the
              engagement you&apos;re asking about, your project-value band where
              asked, your preferred timeline, and any notes you choose to add.
            </p>
            <p>
              If you send a network enquiry from one of the destination pages, we
              record the same contact details, plus which destination you asked
              about and what you are asking for: information, an introduction, or
              consulting. That is the whole of the extra field set.
            </p>
            <p>
              We log standard web-server information: IP address, user-agent,
              page accessed, timestamp. This is used only to operate the site
              and investigate abuse (form spam, scraping).
            </p>
          </Block>

          <Block n="02" title="Why we collect it">
            <p>
              We use what you send to respond to your consulting request and, if
              we go ahead, to run the engagement — that&apos;s it. Email and
              phone are how we reach back. The project location is so we can
              scope the engagement properly. Value band and timeline let us plan
              honestly with you.
            </p>
          </Block>

          {/* ⛔ This section NAMES a new purpose. It does not widen the data
              use, and the three sentences about separation are the point of it:
              five destinations sharing one enquiry form is exactly the shape
              that quietly becomes a shared visitor profile, and the page has to
              say out loud that it isn't one. Adding a destination to the network
              adds nothing to what is collected or who sees it. */}
          <Block n="03" title="Network enquiries">
            <p>
              We use a network enquiry to answer that one enquiry: to send you
              the information you asked for, to make the introduction if that is
              what you asked for, or to talk about consulting. Knowing which
              destination you asked about is how we know who to put you in front
              of.
            </p>
            <p>
              We do not merge your information across the five destinations and
              we do not share it between them. An enquiry about one destination
              is an enquiry about one destination.
            </p>
            <p>
              Clicking through to a destination takes you to a separate business.
              Once you are there, that business&apos;s own privacy practices
              apply and ours do not, and we do not receive your activity on it.
              What happens on their site stays on their side.
            </p>
          </Block>

          <Block n="04" title="Calls & texts">
            <p>
              The inquiry and booking forms ask for a phone number, and they ask
              separately whether {ENTITY} may call and text you at it, including
              by automated dialling system or prerecorded message. That box
              starts unticked. Ticking it is your consent, and we record the
              date and time along with the exact number you gave it for.
            </p>
            <p>
              We only text or autodial a number where that box was ticked. If it
              wasn&apos;t, we may still answer your request with a call placed
              by hand, and that&apos;s all. Consent is not a condition of any
              purchase or service. The form submits either way and we work the
              request either way.
            </p>
            <p>
              Consent belongs to the number, not to you. If the number on your
              record changes, the consent doesn&apos;t follow it to the new one.
            </p>
            <p>
              Message and data rates may apply. Message frequency varies. Reply
              STOP to any text to stop, or email{" "}
              <a
                href="mailto:hello@example.com"
                className="text-brand-red underline-offset-2 hover:underline"
              >
                hello@example.com
              </a>{" "}
              and we&apos;ll take the number off.
            </p>
          </Block>

          <Block n="05" title="What we don't do">
            <p>
              We don&apos;t sell your information. We don&apos;t share it with
              advertisers. We don&apos;t add you to a marketing list, and we
              don&apos;t buy or use data brokers.
            </p>
            <p>
              We don&apos;t use third-party trackers, fingerprinting, or
              behavioral advertising on this site. No Meta Pixel, no Google
              Ads tag, no session-replay tools.
            </p>
          </Block>

          <Block n="06" title="Who has access">
            <p>
              The owner-operator (Alex Builder) sees what you submit. Lead
              data is stored in a Postgres database hosted on infrastructure
              we control, in a US data center. The database is not exposed to
              the public internet.
            </p>
          </Block>

          <Block n="07" title="How long we keep it">
            <p>
              Active leads stay in the system through the project lifecycle
              and for one year after final walk for warranty record-keeping.
              Inactive leads (no contact, no contract) are purged after 24
              months.
            </p>
            <p>
              You can ask us to delete your record at any time. Email{" "}
              <a
                href="mailto:hello@example.com"
                className="text-brand-red underline-offset-2 hover:underline"
              >
                hello@example.com
              </a>{" "}
              with the address and email you submitted under and we&apos;ll
              wipe it within 7 business days.
            </p>
          </Block>

          <Block n="08" title="Cookies & analytics">
            <p>
              We use one cookie: a session cookie for the admin login on{" "}
              <span className="font-mono">/admin</span>. There are no
              advertising cookies on the public site.
            </p>
            {process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN ? (
              <p>
                We use{" "}
                <a
                  href="https://plausible.io/privacy-focused-web-analytics"
                  className="text-brand-red underline-offset-2 hover:underline"
                  rel="noopener"
                  target="_blank"
                >
                  Plausible Analytics
                </a>{" "}
                to count page views and referrers. Plausible doesn&apos;t use
                cookies, doesn&apos;t fingerprint visitors, and doesn&apos;t
                track individuals across sites. It&apos;s GDPR-compliant by
                default.
              </p>
            ) : (
              <p>
                We don&apos;t run any analytics scripts on the public site
                right now — no Plausible, no Google Analytics, no nothing.
              </p>
            )}
          </Block>

          <Block n="09" title="Changes">
            <p>
              If we change anything about how we handle your information,
              we&apos;ll update the date at the top of this page and post a
              short note on the homepage for at least 30 days.
            </p>
          </Block>

          <Block n="10" title="Contact">
            <p>
              Privacy questions go to{" "}
              <a
                href="mailto:hello@example.com"
                className="text-brand-red underline-offset-2 hover:underline"
              >
                hello@example.com
              </a>
              . {ENTITY} · Anytown.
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
            Ready to share your project?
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
