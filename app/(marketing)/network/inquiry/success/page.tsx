import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { contact } from "@/lib/contact";

/**
 * Network intake confirmation.
 *
 * Reachable only by <LeadForm intakeKind="network">'s router.push after a
 * successful submit. Deliberately absent from app/sitemap.ts and noindex, the
 * same mechanism the consulting confirmation uses: a confirmation page in
 * search results is a dead end for the searcher and a fake conversion in the
 * analytics.
 *
 * ⛔ WHAT THIS PAGE IS NOT ALLOWED TO SAY. The request has been RECEIVED by
 * Acme Advisory and nothing more has happened yet. No destination has
 * been contacted, no introduction has been made, and no destination has agreed
 * to anything. Copy that says otherwise turns a routing request into a promise
 * made on somebody else's behalf, which is the one claim this whole surface
 * exists to avoid. The only commitment on this page is the one the rest of the
 * site already makes and operations can meet: a first response inside one
 * business day, from Alex.
 *
 * No DB read, so no force-dynamic.
 */

export const metadata: Metadata = {
  title: "Request received",
  description:
    "Your network request is in. Alex reads these himself and replies inside one business day.",
  robots: { index: false, follow: false },
};

const nextSteps = [
  {
    href: "/network",
    label: "Back to the network",
    detail: "The connected destinations, and what each one actually is.",
  },
  {
    href: "/consulting/inquiry",
    label: "Hire Alex directly",
    detail: "Consultation, coaching, and owner's representation, billed hourly.",
  },
];

export default function NetworkInquirySuccessPage() {
  return (
    <section className="border-b border-border-strong">
      <div className="mx-auto max-w-[920px] px-6 py-24 lg:py-32">
        <p className="mono-label-xs mb-12 text-brand-red">NETWORK INQUIRY</p>

        <h1 className="font-display text-[clamp(2rem,5vw,4.5rem)] leading-[1.05] tracking-[-0.01em]">
          <span className="text-brand-red">RECEIVED.</span>
        </h1>

        <p className="mt-8 max-w-xl text-lg text-muted-foreground">
          Your request is in. Alex reads these himself and you will hear back
          inside one business day, by email, or by phone if that is what you
          asked for.
        </p>

        <p className="mt-6 max-w-xl text-base">
          Nothing has been sent to a destination yet. He will read what you sent
          and tell you which one fits your question, or that the network is not
          the right fit for it.
        </p>

        <p className="mt-6 text-base">
          If it is urgent, call{" "}
          <a
            href={`tel:${contact.phoneTel}`}
            className="font-display text-brand-red underline-offset-4 hover:underline"
          >
            {contact.phoneDisplay}
          </a>
          .
        </p>

        <ul className="mt-12 border-t border-border-strong">
          {nextSteps.map((step) => (
            <li key={step.href} className="service-row border-b border-border-strong">
              <Link
                href={step.href}
                className="group flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-5 sm:px-6"
              >
                <span className="font-display text-xl sm:text-2xl">
                  {step.label}
                </span>
                <span className="text-sm text-muted-foreground">
                  {step.detail}
                </span>
                <span className="mono-label flex items-center gap-2 whitespace-nowrap text-brand-red">
                  Open
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
