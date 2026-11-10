import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { BreadcrumbJsonLd } from "@/components/brand/structured-data";
import { ConsultingCta } from "@/components/marketing/consulting-cta";
import { SheetHero } from "@/components/marketing/sheet-hero";
import { BookingPicker } from "@/components/scheduling/booking-picker";
import { CONSULTING_INTAKE_HREF } from "@/lib/consulting";
import { contact } from "@/lib/contact";
import { addDaysIso, todayIso } from "@/lib/invoicing/dates";
import { sheetGrounds } from "@/lib/marketing-imagery";
import { readAvailability } from "@/lib/queries/scheduling";
import { getPublishedRate } from "@/lib/queries/settings";
import {
  billingSentence,
  BOOKING_HORIZON_DAYS,
  cancellationSentence,
} from "@/lib/scheduling/settings";
import { nowInZone } from "@/lib/scheduling/time";

/**
 * MUST be force-dynamic.
 *
 * This page reads availability and bookings. The Docker build stage prerenders
 * with no DATABASE_URL, every query catches and returns empty, and a static
 * render would bake "nothing is available" into the HTML and serve it until the
 * next rebuild. That exact failure already bit the About portrait on this site
 * once; see the note on app/(marketing)/about/page.tsx.
 *
 * It also depends on the current time (minimum notice, the 90-day horizon), so
 * a cached render would go stale within hours regardless.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const rate = await getPublishedRate();
  return {
    title: "Book a Consultation — Acme Advisory",
    description: `Pick a time with Alex Builder for construction consulting, bid review, or owner's-representative work in Anytown. ${rate.display} an hour, flat, plus expenses.`,
    alternates: { canonical: "/consulting/schedule" },
    openGraph: {
      title: "Book a Consultation — Acme Advisory",
      description:
        "Hourly construction consulting in Anytown. Pick a time that works.",
      images: ["/img/og.jpg"],
    },
  };
}

export default async function SchedulePage() {
  const rate = await getPublishedRate();
  const first = todayIso();
  const last = addDaysIso(first, BOOKING_HORIZON_DAYS);
  const now = nowInZone();

  // ONE gateway read, three states. Fixes DEGRADE-001: this page used to take
  // three separately-swallowing reads and treat "[] because the database is
  // down" the same as "[] because no hours are set", then publish the second as
  // a statement of fact. `busy` still carries times only - see the note in
  // lib/queries/scheduling.ts.
  const { rules, exceptions, busy, source } = await readAvailability(
    first,
    last,
  );
  const hasAnyAvailability = source === "live";
  const availabilityUnknown = source === "unavailable";

  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Consulting", url: "/consulting" },
          { name: "Book a Consultation", url: "/consulting/schedule" },
        ]}
      />

      <SheetHero
        eyebrow="SCHEDULE · ANYTOWN · EASTERN"
        title="PICK A TIME."
        accent="BRING THE BIDS."
        image={sheetGrounds.schedule}
        lede={
          <p>
            An hour with somebody who reads these for a living, on your side of
            the table. Pick a length, pick a time, and tell me what we are
            looking at.
          </p>
        }
      />

      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-16">
          {hasAnyAvailability ? (
            <Suspense fallback={<BookingPickerSkeleton />}>
              <BookingPicker
                rules={rules}
                exceptions={exceptions}
                busy={busy}
                nowDate={now.date}
                nowMinute={now.minute}
                firstDate={first}
                lastDate={last}
                defaultSource="schedule"
              />
            </Suspense>
          ) : (
            /*
             * TWO different empty states, because they are two different facts
             * and only one of them is ours to assert (DEGRADE-001).
             *
             *  - none-configured: no availability rules are set. Showing an
             *    empty calendar would read as "he is booked solid", which is a
             *    different and false claim, so we say what is true.
             *  - unavailable: we could not read the calendar. We do NOT know
             *    whether booking is open, so we must not say it is not. This
             *    branch used to be impossible to reach because the reads
             *    swallowed to [] and landed in the sentence above it.
             */
            <div className="max-w-2xl space-y-5 border border-border-strong bg-surface p-8">
              <p className="mono-label-xs text-brand-red">
                {availabilityUnknown
                  ? "CALENDAR UNAVAILABLE RIGHT NOW"
                  : "ONLINE BOOKING NOT OPEN YET"}
              </p>
              <h2 className="font-display text-3xl">
                Call and we will find a time.
              </h2>
              <p className="text-muted-foreground">
                {availabilityUnknown
                  ? "We cannot load the calendar at the moment, so we cannot show you what is free. This is a problem on our end, not a closed diary. The phone reaches Alex directly and works either way."
                  : "Online scheduling is not switched on yet. The fastest route is the phone, and it reaches Alex directly."}
              </p>
              <p className="text-lg">
                <a
                  href={`tel:${contact.phoneTel}`}
                  className="font-medium text-brand-red underline underline-offset-4"
                >
                  {contact.phoneDisplay}
                </a>
              </p>
              <p className="text-sm text-muted-foreground">
                Or{" "}
                <Link
                  href="/consulting/inquiry"
                  className="text-brand-red underline underline-offset-4"
                >
                  send a written inquiry
                </Link>{" "}
                and you will get a reply inside one business day.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Terms. Every sentence here is derived, never typed twice. */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-16">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            WHAT YOU ARE BOOKING
          </p>
          <div className="grid gap-8 lg:grid-cols-2 lg:gap-16">
            <p className="text-base leading-relaxed text-muted-foreground">
              {billingSentence(rate)}
            </p>
            <p className="text-base leading-relaxed text-muted-foreground">
              {cancellationSentence()}
            </p>
          </div>
          <p className="mt-10 text-sm text-muted-foreground">
            Prefer to write it out first?{" "}
            <Link
              href="/consulting/inquiry"
              className="text-brand-red underline underline-offset-4"
            >
              Send the details instead
            </Link>{" "}
            or read the{" "}
            <Link
              href="/consulting/rates"
              className="text-brand-red underline underline-offset-4"
            >
              full rate and terms
            </Link>
            .
          </p>
        </div>
      </section>

      <ConsultingCta
        headline="Rather start on paper?"
        body="Send a written inquiry and you will hear back inside one business day."
        href={CONSULTING_INTAKE_HREF}
        label="Written inquiry"
        showSchedule={false}
      />
    </>
  );
}

/**
 * BookingPicker calls useSearchParams(), so the subtree is client-only until
 * hydration. A null fallback ships an empty primary CTA page on slow phones —
 * the same UX-001 failure we already fixed on inquiry and login.
 */
function BookingPickerSkeleton() {
  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
      <p role="status" className="sr-only">
        Loading the booking calendar.
      </p>
      <div aria-hidden className="space-y-10">
        <div className="space-y-3">
          <div className="h-3 w-40 bg-foreground/10" />
          <div className="h-16 w-full border border-border" />
          <div className="h-16 w-full border border-border" />
          <div className="h-16 w-full border border-border" />
        </div>
        <div className="h-64 w-full border border-border bg-surface" />
      </div>
      <div aria-hidden className="h-48 border border-border bg-surface" />
    </div>
  );
}
