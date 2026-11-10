"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Phone } from "lucide-react";

import { contact } from "@/lib/contact";

/**
 * Bottom-anchored mobile-only action bar: tap-to-call + book-a-time.
 *
 * Tap-to-call is the single highest-leverage mobile conversion element for
 * home-services, so it gets equal billing with the calendar CTA.
 *
 * Hidden on desktop (sm+) and on the intake/booking forms it would sit on top
 * of, plus the operator UI.
 *
 * Always rendered (no scroll listener) so it never causes a layout-shift flash.
 * Bottom inset respects iOS safe-area.
 */

export type StickyCta = {
  href: string;
  label: string;
  ariaLabel: string;
};

/**
 * Points at the CALENDAR, not the inquiry form: booking a time is one tap and
 * ends with an appointment, where the form ends with a wait for a callback.
 * The form is still linked from the schedule page for anyone who would rather
 * write it out first.
 */
const CONSULTING_CTA: StickyCta = {
  href: "/consulting/schedule",
  label: "Book a Time",
  ariaLabel: "Book a Time - pick a consultation slot",
};

/**
 * Null means render nothing. Pure and exported so the routing rule is tested
 * without a DOM - the component itself is only `usePathname` plus markup.
 */
export function stickyCtaFor(pathname: string | null | undefined): StickyCta | null {
  if (!pathname) return CONSULTING_CTA;
  // The forms the bar would duplicate, the client's own booking page, and the
  // operator UI.
  if (
    pathname.startsWith("/consulting/inquiry") ||
    pathname.startsWith("/consulting/schedule") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/b/")
  ) {
    return null;
  }
  return CONSULTING_CTA;
}

export function MobileStickyCta() {
  const pathname = usePathname();
  const cta = stickyCtaFor(pathname);
  if (!cta) return null;

  return (
    <div
      aria-hidden={false}
      className="sm:hidden fixed inset-x-0 bottom-0 z-40 border-t-[3px] border-brand-red bg-chrome text-chrome-foreground"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0)" }}
    >
      <div className="mx-auto flex max-w-[1440px] items-stretch gap-0">
        <a
          href={`tel:${contact.phoneTel}`}
          className="flex flex-1 items-center justify-center gap-2 px-4 py-4 mono-label hover:bg-white/10 active:bg-white/10 transition-colors"
          aria-label={`Call ${contact.phoneDisplay}`}
        >
          <Phone className="h-4 w-4" />
          Call
        </a>
        <Link
          href={cta.href}
          className="flex flex-1 items-center justify-center gap-2 bg-brand-red px-5 py-4 mono-label text-primary-foreground hover:bg-brand-red-strong active:bg-brand-red-strong transition-colors"
          aria-label={cta.ariaLabel}
        >
          {cta.label}
          <span aria-hidden>→</span>
        </Link>
      </div>
    </div>
  );
}
