import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { checkRate } from "@/lib/rate-limit";

import { CancelBooking } from "@/components/scheduling/cancel-booking";
import { contact } from "@/lib/contact";
import { getBookingByToken } from "@/lib/queries/scheduling";
import { getPublishedRate } from "@/lib/queries/settings";
import {
  billingSentence,
  cancellationSentence,
} from "@/lib/scheduling/settings";
import { formatDayLong, formatRange, nowInZone } from "@/lib/scheduling/time";
import { compareIso } from "@/lib/invoicing/dates";
import {
  meetingPreferenceLabels,
  type MeetingPreference,
} from "@/lib/validators/booking";

/**
 * The client's own view of their booking. Doubles as the confirmation page:
 * createBooking redirects here, so "you are booked" and "here is your booking"
 * are the same URL and the email link cannot ever show something different from
 * what they saw at the end of the flow.
 *
 * WHY IT LIVES AT /b AND NOT UNDER /admin
 * The root proxy matcher redirects every cookie-less /admin request to the login
 * screen, which would 302 every real recipient of the email. Same reasoning as
 * /i/<token> for invoices.
 *
 * WHY EVERY FAILURE IS AN IDENTICAL 404
 * Malformed token, unknown token, revoked token - all notFound(). A
 * distinguishable response tells a prober that a particular token used to
 * exist, which leaks that a client relationship exists. getBookingByToken
 * shape-gates before it queries, so a garbage path segment never becomes load.
 *
 * WHY IT IS RATE LIMITED, AT THE SAME CEILING AS /i/<token>
 * `/i/<token>` carried a 60-per-5-minute shield and this page carried none,
 * while lib/rate-limit.ts described the invoice page as "the ONE unauthenticated
 * surface that reads client data". There are two. This page is unauthenticated
 * and renders a name, an email address, a phone number, a project location and
 * whatever the client wrote in the topic field - the same class of data, on the
 * same kind of link, forwarded through the same inboxes.
 *
 * The 256-bit token is what makes guessing infeasible, so this is not a
 * guessing control; it is the ceiling on what a single leaked or forwarded link
 * can cost, and it keeps the two token surfaces from drifting apart again.
 */

export const dynamic = "force-dynamic";

/** Never let a booking page into an index or a link preview. */
export const metadata: Metadata = {
  title: "Your appointment — Acme Advisory",
  robots: { index: false, follow: false },
  // Same posture as /i/[token]: a forwarded manage link must not leak into
  // Referer when the client clicks out.
  referrer: "no-referrer",
};

/** Same derivation as /i/<token>, so the two surfaces bucket identically. */
async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export default async function BookingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  // Same ceiling and same failure mode as /i/<token>: getBookingByToken already
  // shape-gates before it queries, so this bounds the cost of WELL-FORMED
  // guesses only, and exceeding it returns the identical 404 every other
  // failure returns rather than a distinguishable "slow down".
  const { allowed } = checkRate(`booking-view:${await clientIp()}`, {
    max: 60,
    windowMs: 300_000,
  });
  if (!allowed) notFound();

  const booking = await getBookingByToken(token);
  if (!booking) notFound();

  const rate = await getPublishedRate();

  const cancelled = booking.status === "cancelled";
  const now = nowInZone();
  const past =
    compareIso(booking.slotDate, now.date) < 0 ||
    (booking.slotDate === now.date && booking.endMinute <= now.minute);

  const when = `${formatDayLong(booking.slotDate)}, ${formatRange(
    booking.startMinute,
    booking.durationMinutes,
  )} Eastern`;

  return (
    <main className="mx-auto max-w-[720px] px-6 py-16 sm:py-24">
      <p className="mono-label-xs mb-8 text-muted-foreground">
        {cancelled ? "CANCELLED" : past ? "PAST APPOINTMENT" : "CONFIRMED"}
      </p>

      <h1 className="font-display text-[clamp(30px,6vw,64px)] leading-[1.02]">
        {cancelled ? (
          <>
            THIS ONE IS
            <br />
            <span className="text-brand-red">CANCELLED.</span>
          </>
        ) : past ? (
          <>
            THANKS FOR
            <br />
            <span className="text-brand-red">YOUR TIME.</span>
          </>
        ) : (
          <>
            YOU ARE ON
            <br />
            <span className="text-brand-red">THE CALENDAR.</span>
          </>
        )}
      </h1>

      <div className="mt-10 border border-border-strong">
        <p className="mono-label-xs border-b border-border-strong px-5 py-3 text-muted-foreground">
          APPOINTMENT
        </p>
        <dl className="divide-y divide-border/60">
          <Row label="When" value={when} strike={cancelled} />
          <Row label="Length" value={booking.kindLabel} />
          <Row label="Name" value={booking.fullName} />
          {booking.meetingPreference ? (
            <Row
              label="Meeting"
              value={
                meetingPreferenceLabels[
                  booking.meetingPreference as MeetingPreference
                ] ?? booking.meetingPreference
              }
            />
          ) : null}
          {booking.projectLocation ? (
            <Row label="Location" value={booking.projectLocation} />
          ) : null}
          {booking.topic ? (
            <Row label="What we are covering" value={booking.topic} />
          ) : null}
        </dl>
      </div>

      {cancelled ? (
        <div className="mt-10 space-y-5">
          <p className="text-muted-foreground">
            That time is back on the calendar. Book another whenever you are
            ready, or call and we will sort it out.
          </p>
          <div className="flex flex-wrap items-center gap-5">
            <Link
              href="/consulting/schedule"
              className="inline-flex items-center gap-2 bg-brand-red px-5 py-3 mono-label text-primary-foreground transition-colors hover:bg-brand-red-strong"
            >
              Book another time →
            </Link>
            <a
              href={`tel:${contact.phoneTel}`}
              className="mono-label-xs underline underline-offset-4"
            >
              {contact.phoneDisplay}
            </a>
          </div>
        </div>
      ) : (
        <div className="mt-10 space-y-6">
          <p className="text-base leading-relaxed text-muted-foreground">
            {billingSentence(rate)}
          </p>
          {!past ? (
            <>
              <p className="text-base leading-relaxed text-muted-foreground">
                {cancellationSentence()}
              </p>
              <div className="pt-2">
                <CancelBooking token={token} />
              </div>
            </>
          ) : null}
          <p className="border-t border-border pt-6 text-sm text-muted-foreground">
            Questions before then? Call{" "}
            <a
              href={`tel:${contact.phoneTel}`}
              className="underline underline-offset-4"
            >
              {contact.phoneDisplay}
            </a>{" "}
            or email{" "}
            <a
              href={`mailto:${contact.email}`}
              className="underline underline-offset-4"
            >
              {contact.email}
            </a>
            .
          </p>
        </div>
      )}
    </main>
  );
}

function Row({
  label,
  value,
  strike,
}: {
  label: string;
  value: string;
  strike?: boolean;
}) {
  return (
    <div className="px-5 py-4">
      <dt className="mono-label-xs text-muted-foreground">{label}</dt>
      <dd
        className={
          strike
            ? "mt-1 text-base text-muted-foreground line-through"
            : "mt-1 text-base text-foreground"
        }
      >
        {value}
      </dd>
    </div>
  );
}
