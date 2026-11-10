import type { Metadata } from "next";
import Link from "next/link";

import { AvailabilityEditor } from "@/components/admin/availability-editor";
import { BookingRowActions } from "@/components/admin/booking-row-actions";
import { addDaysIso, todayIso } from "@/lib/invoicing/dates";
import { hasPhoneConsent, phoneConsentLabel } from "@/lib/leads-display";
import {
  getAvailabilityExceptions,
  getAvailabilityRules,
  getBookingsInRange,
} from "@/lib/queries/scheduling";
import { availabilityFor } from "@/lib/scheduling/slots";
import {
  addMonthsIso,
  daysInMonth,
  formatClock,
  formatDayLong,
  formatMonthYear,
  formatRange,
  monthKey,
  startOfMonthIso,
  weekdayOfIso,
  WEEKDAY_SHORT,
} from "@/lib/scheduling/time";
import {
  bookingStatusLabels,
  meetingPreferenceLabels,
  type BookingStatus,
  type MeetingPreference,
} from "@/lib/validators/booking";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Calendar · Admin",
};

/**
 * Alex's calendar: what is booked, and when he is bookable.
 *
 * The month is a URL parameter, not component state, so a browser Back button
 * works and a link to a specific month can be sent to somebody. It is validated
 * into a real month start before it reaches any date arithmetic - a hand-typed
 * ?month=banana must render this month, not throw.
 */
export default async function AdminCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { month: monthParam } = await searchParams;
  const today = todayIso();

  let month = startOfMonthIso(today);
  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    const candidate = `${monthParam}-01`;
    try {
      month = startOfMonthIso(candidate);
    } catch {
      // Not a real month. Fall through to this one.
    }
  }

  const monthEnd = addDaysIso(addMonthsIso(month, 1), -1);

  const [bookings, rules, exceptions] = await Promise.all([
    getBookingsInRange(month, monthEnd),
    getAvailabilityRules(),
    getAvailabilityExceptions(today, addDaysIso(today, 365)),
  ]);

  const ruleInputs = rules.map((r) => ({
    weekday: r.weekday,
    startMinute: r.startMinute,
    endMinute: r.endMinute,
    active: r.active,
  }));
  const exceptionInputs = exceptions.map((e) => ({
    exceptionDate: e.exceptionDate,
    opens: e.opens,
    startMinute: e.startMinute,
    endMinute: e.endMinute,
  }));

  const dates: string[] = [];
  for (let d = 1; d <= daysInMonth(month); d++) {
    dates.push(`${month.slice(0, 7)}-${String(d).padStart(2, "0")}`);
  }
  const leading = weekdayOfIso(dates[0]!);

  // Cancelled bookings stay visible in the day list but must not colour the
  // month grid - a cancelled slot is an open slot.
  const live = bookings.filter((b) => b.status !== "cancelled");
  const byDate = new Map<string, typeof bookings>();
  for (const b of bookings) {
    const list = byDate.get(b.slotDate) ?? [];
    list.push(b);
    byDate.set(b.slotDate, list);
  }

  const upcoming = live
    .filter((b) => b.slotDate >= today)
    .sort((a, b) =>
      a.slotDate === b.slotDate
        ? a.startMinute - b.startMinute
        : a.slotDate < b.slotDate
          ? -1
          : 1,
    );

  const prevMonth = monthKey(addMonthsIso(month, -1));
  const nextMonth = monthKey(addMonthsIso(month, 1));

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-6 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {live.length} booked in {formatMonthYear(month)} ·{" "}
            {upcoming.length} still to come
          </p>
        </div>
        <nav className="flex items-center gap-2 text-sm">
          <Link
            href={`/admin/calendar?month=${prevMonth}`}
            className="rounded-md border border-border px-3 py-2 hover:bg-muted"
          >
            ← {formatMonthYear(`${prevMonth}-01`)}
          </Link>
          <Link
            href={`/admin/calendar?month=${nextMonth}`}
            className="rounded-md border border-border px-3 py-2 hover:bg-muted"
          >
            {formatMonthYear(`${nextMonth}-01`)} →
          </Link>
        </nav>
      </header>

      {/* ---- Month grid ---------------------------------------------------- */}
      <section className="rounded-lg border border-border bg-card">
        <div className="grid grid-cols-7 border-b border-border">
          {WEEKDAY_SHORT.map((d) => (
            <div
              key={d}
              className="px-2 py-2 text-center text-xs font-medium text-muted-foreground"
            >
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {Array.from({ length: leading }, (_, i) => (
            <div key={`blank-${i}`} className="min-h-24 border-b border-l border-border/60" />
          ))}
          {dates.map((date) => {
            const dayBookings = (byDate.get(date) ?? []).filter(
              (b) => b.status !== "cancelled",
            );
            const open = availabilityFor(date, ruleInputs, exceptionInputs).length > 0;
            const isToday = date === today;
            return (
              <div
                key={date}
                className={`min-h-24 border-b border-l border-border/60 p-1.5 ${
                  isToday ? "bg-muted/60" : ""
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`text-xs ${
                      isToday ? "font-semibold" : "text-muted-foreground"
                    }`}
                  >
                    {Number(date.slice(8, 10))}
                  </span>
                  {open ? (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                      title="Available this day"
                    />
                  ) : null}
                </div>
                <ul className="mt-1 space-y-0.5">
                  {dayBookings.map((b) => (
                    <li
                      key={b.id}
                      className="truncate rounded bg-primary/10 px-1 py-0.5 text-[11px] leading-tight"
                      title={`${formatClock(b.startMinute)} ${b.fullName}`}
                    >
                      {formatClock(b.startMinute)} {b.fullName}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* ---- Upcoming list -------------------------------------------------- */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Coming up</h2>
        {upcoming.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
            Nothing booked from today onward in {formatMonthYear(month)}. If the
            weekly hours below are empty, the public booking page says so
            honestly rather than showing an empty calendar.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {upcoming.map((b) => {
              const consented = hasPhoneConsent({
                phone: b.phone,
                consentAt: b.consentAt,
                consentPhone: b.consentPhone,
              });
              return (
                <li key={b.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {formatDayLong(b.slotDate)} ·{" "}
                        {formatRange(b.startMinute, b.durationMinutes)}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {b.fullName} · {b.kindLabel}
                        {b.meetingPreference
                          ? ` · ${
                              meetingPreferenceLabels[
                                b.meetingPreference as MeetingPreference
                              ] ?? b.meetingPreference
                            }`
                          : ""}
                      </p>
                    </div>
                    <span className="rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground">
                      {bookingStatusLabels[b.status as BookingStatus] ?? b.status}
                    </span>
                  </div>

                  <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                    <div className="flex gap-2">
                      <dt className="text-muted-foreground">Email</dt>
                      <dd className="min-w-0 truncate">
                        <a href={`mailto:${b.email}`} className="underline">
                          {b.email}
                        </a>
                      </dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="text-muted-foreground">Phone</dt>
                      <dd>
                        <a href={`tel:${b.phone}`} className="underline">
                          {b.phone}
                        </a>{" "}
                        {/* The person reading this is the person about to make
                            the call, so the call-only status travels with the
                            number and never sits somewhere else on the page. */}
                        <span
                          className={
                            consented
                              ? "text-xs text-muted-foreground"
                              : "text-xs font-medium text-amber-600"
                          }
                        >
                          ({phoneConsentLabel({
                            phone: b.phone,
                            consentAt: b.consentAt,
                            consentPhone: b.consentPhone,
                          })})
                        </span>
                      </dd>
                    </div>
                    {b.projectLocation ? (
                      <div className="flex gap-2">
                        <dt className="text-muted-foreground">Location</dt>
                        <dd>{b.projectLocation}</dd>
                      </div>
                    ) : null}
                    {b.source ? (
                      <div className="flex gap-2">
                        <dt className="text-muted-foreground">Source</dt>
                        <dd>{b.source}</dd>
                      </div>
                    ) : null}
                  </dl>

                  {b.topic ? (
                    <p className="rounded-md bg-muted/60 p-3 text-sm whitespace-pre-wrap">
                      {b.topic}
                    </p>
                  ) : null}

                  <BookingRowActions id={b.id} status={b.status} />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ---- Availability --------------------------------------------------- */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">When you are bookable</h2>
        <AvailabilityEditor rules={rules} exceptions={exceptions} />
      </section>
    </div>
  );
}
