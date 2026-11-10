"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";

import { PhoneConsent } from "@/components/leads/phone-consent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createBooking } from "@/lib/actions/bookings";
import { deriveSource } from "@/lib/attribution";
import { compareIso } from "@/lib/invoicing/dates";
import {
  bookingKinds,
  DEFAULT_BOOKING_KIND,
  type BookingKindSlug,
} from "@/lib/scheduling/settings";
import {
  bookableDates,
  slotsFor,
  type BusyInput,
  type ExceptionInput,
  type RuleInput,
  type SlotPolicy,
} from "@/lib/scheduling/slots";
import {
  addMonthsIso,
  daysInMonth,
  formatClock,
  formatDayLong,
  formatMonthYear,
  formatRange,
  startOfMonthIso,
  weekdayOfIso,
  WEEKDAY_SHORT,
} from "@/lib/scheduling/time";
import { cn } from "@/lib/utils";
import {
  bookingInputSchema,
  meetingPreferenceLabels,
  meetingPreferences,
  type BookingInput,
} from "@/lib/validators/booking";

/**
 * The public booking flow: length, then day, then time, then details.
 *
 * WHY THE SLOT MATH RUNS IN THE BROWSER
 * lib/scheduling/slots.ts is pure - no database, no Next, no clock of its own -
 * so the same functions the server validates with also run here. Switching from
 * 1 hour to 2 hours re-filters the whole month instantly with no round trip, and
 * there is no second implementation to disagree with the first.
 *
 * The server re-checks the slot inside createBooking before it inserts, and the
 * database's overlap constraint catches the genuinely concurrent case. Nothing
 * here is trusted; it is a fast, honest preview of what the server will accept.
 *
 * WHAT IS SENT DOWN, AND WHAT IS NOT
 * `busy` carries times ONLY - no names, no email addresses. getBusySlots never
 * selects them, so no PII can reach this bundle even by accident. A visitor can
 * already infer the busy times from the grid; they must not be able to infer
 * who is in them.
 *
 * `now` is fixed at server render. The page is force-dynamic so it is fresh per
 * request, and a tab left open past a slot's start fails at submit with a
 * friendly "pick another" rather than silently booking the past.
 */

export type BookingPickerProps = {
  rules: RuleInput[];
  exceptions: ExceptionInput[];
  busy: BusyInput[];
  /** Local "now" in Anytown, from the server. */
  nowDate: string;
  nowMinute: number;
  /** Inclusive bookable window. */
  firstDate: string;
  lastDate: string;
  /** Attribution fallback when there is no ?ref, UTM or off-site referrer. */
  defaultSource?: string;
};

export function BookingPicker({
  rules,
  exceptions,
  busy,
  nowDate,
  nowMinute,
  firstDate,
  lastDate,
  defaultSource,
}: BookingPickerProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const loadedAt = useRef(Date.now());

  const [kindSlug, setKindSlug] = useState<BookingKindSlug>(DEFAULT_BOOKING_KIND);
  const [month, setMonth] = useState(() => startOfMonthIso(nowDate));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedStart, setSelectedStart] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const kind = bookingKinds.find((k) => k.slug === kindSlug)!;

  const policy: SlotPolicy = useMemo(
    () => ({ nowDate, nowMinute, firstDate, lastDate }),
    [nowDate, nowMinute, firstDate, lastDate],
  );

  // Every date in the visible month, plus the leading blanks that align the
  // first row under the right weekday column.
  const grid = useMemo(() => {
    const total = daysInMonth(month);
    const dates: string[] = [];
    for (let d = 1; d <= total; d++) {
      dates.push(`${month.slice(0, 7)}-${String(d).padStart(2, "0")}`);
    }
    return { leading: weekdayOfIso(dates[0]!), dates };
  }, [month]);

  const openDates = useMemo(
    () =>
      bookableDates(grid.dates, kind.durationMinutes, rules, exceptions, busy, policy),
    [grid.dates, kind.durationMinutes, rules, exceptions, busy, policy],
  );

  const slots = useMemo(() => {
    if (!selectedDate) return [];
    return slotsFor(selectedDate, kind.durationMinutes, rules, exceptions, busy, policy);
  }, [selectedDate, kind.durationMinutes, rules, exceptions, busy, policy]);

  /**
   * ACCESSIBILITY: picking a date inserts a whole block of time buttons, and
   * picking a time inserts an entire form. Sighted users watch that happen.
   * Without a status message a screen-reader user gets silence, and the new
   * controls sit behind the rest of the month in the tab order, so there is
   * nothing to discover unless you already know to keep going. WCAG 4.1.3.
   *
   * One region, not one per step: a single status node that re-reads on change
   * is announced once. Separate regions per step race each other.
   */
  const stepStatus = useMemo(() => {
    if (selectedDate && selectedStart !== null) {
      return `${formatClock(selectedStart)} on ${formatDayLong(selectedDate)} selected. Your details are the next step, below.`;
    }
    if (selectedDate) {
      if (slots.length === 0) {
        return `${formatDayLong(selectedDate)} selected. That day is full. Pick another date.`;
      }
      return `${formatDayLong(selectedDate)} selected. ${slots.length} ${slots.length === 1 ? "time is" : "times are"} available in the next step, below.`;
    }
    return "";
  }, [selectedDate, selectedStart, slots.length]);

  /**
   * Send focus to the step that just appeared, rather than leaving the person
   * stranded mid-calendar with fifteen more date buttons between them and the
   * times they just asked for. This is a numbered stepper, so advancing to the
   * revealed step is the expected move, not a focus steal.
   *
   * Skips the first render so a deep link does not yank focus on arrival.
   */
  const timeStepRef = useRef<HTMLHeadingElement | null>(null);
  const detailsStepRef = useRef<HTMLHeadingElement | null>(null);
  const hasMounted = useRef(false);

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    if (selectedStart !== null) detailsStepRef.current?.focus();
    else if (selectedDate) timeStepRef.current?.focus();
  }, [selectedDate, selectedStart]);

  // Month nav bounds: never page outside the published window.
  const canGoBack = compareIso(month, startOfMonthIso(firstDate)) > 0;
  const canGoForward = compareIso(addMonthsIso(month, 1), lastDate) <= 0;

  /**
   * Changing the length can invalidate the chosen day or time - a 2-hour
   * appointment may not fit where a 30-minute one did. Clearing the downstream
   * selection is the honest response; leaving a stale 3:00 PM highlighted while
   * the slot list no longer contains it is the shadow-state bug.
   */
  const changeKind = useCallback(
    (slug: BookingKindSlug) => {
      setKindSlug(slug);
      setSelectedStart(null);
      setFormError(null);
      setSelectedDate((current) => {
        if (!current) return null;
        const next = bookingKinds.find((k) => k.slug === slug)!;
        const stillOpen = slotsFor(
          current,
          next.durationMinutes,
          rules,
          exceptions,
          busy,
          policy,
        ).length;
        return stillOpen > 0 ? current : null;
      });
    },
    [rules, exceptions, busy, policy],
  );

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<BookingInput>({
    resolver: zodResolver(bookingInputSchema),
    defaultValues: {
      slotDate: "",
      startMinute: 0,
      kindSlug: DEFAULT_BOOKING_KIND,
      fullName: "",
      email: "",
      phone: "",
      phoneConsent: false,
      topic: "",
      projectLocation: "",
      meetingPreference: "phone",
    },
  });

  const phone = watch("phone") ?? "";
  const phoneConsent = watch("phoneConsent") ?? false;

  /**
   * ⛔ THE SLOT LIVES IN COMPONENT STATE, BUT ZOD VALIDATES THE FORM STATE.
   *
   * `slotDate`, `startMinute` and `kindSlug` are chosen with buttons in steps
   * 01-03, not with registered inputs, so react-hook-form never learned about
   * them. Its values stayed on the defaults below forever:
   *
   *     slotDate: ""   startMinute: 0   kindSlug: DEFAULT_BOOKING_KIND
   *
   * zodResolver validates that object, `slotDate: ""` fails `isoDate`, and
   * `handleSubmit` therefore refused to call `onSubmit` on EVERY submission.
   * No server action ran, no row was written, and because the form renders a
   * FieldErrorText for fullName/email/phone/projectLocation/topic and none for
   * slotDate, the error had nowhere to appear. The button was silent, not
   * broken-looking. Measured: submit fired, zero POSTs, zero booking rows.
   *
   * onSubmit overrides all three from component state anyway, so the values
   * were never wrong where it counted - they were only wrong where the guard
   * reads them. Mirroring them into form state is what makes the guard true,
   * and it keeps the schema as the single description of a valid booking
   * rather than adding a second, weaker client-side one.
   */
  useEffect(() => {
    setValue("slotDate", selectedDate ?? "", { shouldValidate: false });
    setValue("startMinute", selectedStart ?? 0, { shouldValidate: false });
    setValue("kindSlug", kindSlug, { shouldValidate: false });
  }, [selectedDate, selectedStart, kindSlug, setValue]);

  async function onSubmit(values: BookingInput) {
    setFormError(null);
    if (!selectedDate || selectedStart === null) {
      setFormError("Pick a day and a time first.");
      return;
    }

    const result = await createBooking({
      ...values,
      slotDate: selectedDate,
      startMinute: selectedStart,
      kindSlug,
      source: deriveSource(new URLSearchParams(searchParams.toString()), defaultSource),
      _formLoadedAt: loadedAt.current,
    });

    if (!result.ok) {
      setFormError(result.error);
      // The slot went while they were typing. Send them back to the grid rather
      // than leaving a submit button that can only fail.
      if (result.slotGone) {
        setSelectedStart(null);
        router.refresh();
      }
      return;
    }

    // Honeypot trips return `{ ok: true, token: "" }` so bots stop retrying.
    // Navigating to `/b/` with an empty token is a broken confirmation page.
    if (!result.token) {
      setFormError(null);
      return;
    }
    router.push(`/b/${result.token}`);
  }

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
      {/*
       * Rendered unconditionally and left empty until there is something to
       * say. A live region that mounts at the same moment its text arrives is
       * frequently missed, because the assistive technology never saw the
       * empty node to compare against.
       */}
      <p role="status" aria-live="polite" className="sr-only">
        {stepStatus}
      </p>
      <div className="min-w-0 space-y-14">
        {/* ---- 01 LENGTH ------------------------------------------------ */}
        <section aria-labelledby="step-length">
          <StepHeading n="01" id="step-length">
            How long do you need?
          </StepHeading>
          <ol className="border-t border-border-strong">
            {bookingKinds.map((k) => {
              const active = k.slug === kindSlug;
              return (
                <li key={k.slug} className="border-b border-border-strong">
                  <button
                    type="button"
                    onClick={() => changeKind(k.slug)}
                    aria-pressed={active}
                    className={cn(
                      "group grid w-full grid-cols-[auto_1fr_auto] items-center gap-4 px-4 py-5 text-left transition-colors sm:px-6",
                      active
                        ? "bg-brand-red text-primary-foreground"
                        : "hover:bg-surface",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex h-5 w-5 flex-none items-center justify-center border",
                        active
                          ? "border-primary-foreground bg-primary-foreground"
                          : "border-current/40",
                      )}
                    >
                      {active ? (
                        <Check className="h-3.5 w-3.5 text-brand-red" />
                      ) : null}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-display text-xl sm:text-2xl">
                        {k.label}
                      </span>
                      <span
                        className={cn(
                          "mt-0.5 block text-sm",
                          active ? "text-white/80" : "text-muted-foreground",
                        )}
                      >
                        {k.summary}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="mt-4 text-sm text-muted-foreground">{kind.bestFor}</p>
        </section>

        {/* ---- 02 DAY --------------------------------------------------- */}
        <section aria-labelledby="step-day">
          <StepHeading n="02" id="step-day">
            Pick a day
          </StepHeading>

          <div className="border border-border-strong">
            <div className="flex items-center justify-between border-b border-border-strong px-4 py-3">
              <button
                type="button"
                onClick={() => setMonth((m) => addMonthsIso(m, -1))}
                disabled={!canGoBack}
                className="inline-flex h-11 w-11 items-center justify-center border border-border-strong transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-30"
                aria-label="Previous month"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
              </button>
              <p aria-live="polite" className="mono-label text-center">
                {formatMonthYear(month)}
              </p>
              <button
                type="button"
                onClick={() => setMonth((m) => addMonthsIso(m, 1))}
                disabled={!canGoForward}
                className="inline-flex h-11 w-11 items-center justify-center border border-border-strong transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-30"
                aria-label="Next month"
              >
                <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <div className="grid grid-cols-7 border-b border-border-strong">
              {WEEKDAY_SHORT.map((d) => (
                <div
                  key={d}
                  className="mono-label-xs px-1 py-2 text-center text-muted-foreground"
                >
                  <span aria-hidden>{d.slice(0, 1)}</span>
                  <span className="sr-only">{d}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {Array.from({ length: grid.leading }, (_, i) => (
                <div key={`blank-${i}`} aria-hidden className="aspect-square" />
              ))}
              {grid.dates.map((date) => {
                const open = openDates.has(date);
                const isSelected = date === selectedDate;
                const day = Number(date.slice(8, 10));
                return (
                  <button
                    key={date}
                    type="button"
                    disabled={!open}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedDate(date);
                      setSelectedStart(null);
                      setFormError(null);
                    }}
                    className={cn(
                      "relative aspect-square border-b border-l border-border/60 text-sm transition-colors first:border-l-0",
                      open
                        ? "font-medium hover:bg-brand-red/15"
                        : "cursor-not-allowed text-muted-foreground/35",
                      isSelected && "bg-brand-red text-primary-foreground hover:bg-brand-red",
                    )}
                    aria-label={
                      open
                        ? `${formatDayLong(date)} - times available`
                        : `${formatDayLong(date)} - nothing available`
                    }
                  >
                    {day}
                    {open && !isSelected ? (
                      <span
                        aria-hidden
                        className="absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 bg-brand-red"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {openDates.size === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              Nothing open in {formatMonthYear(month)} for a {kind.label.toLowerCase()}{" "}
              appointment. Try the next month, a shorter appointment, or call and
              we will find a time.
            </p>
          ) : null}
        </section>

        {/* ---- 03 TIME -------------------------------------------------- */}
        {selectedDate ? (
          <section aria-labelledby="step-time">
            <StepHeading n="03" id="step-time" headingRef={timeStepRef}>
              {formatDayLong(selectedDate)}
            </StepHeading>
            {slots.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                That day just filled up. Pick another.
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-px border border-border-strong bg-border-strong sm:grid-cols-3 lg:grid-cols-4">
                {slots.map((s) => {
                  const active = s.startMinute === selectedStart;
                  return (
                    <li key={s.startMinute}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedStart(s.startMinute);
                          setFormError(null);
                        }}
                        className={cn(
                          "flex h-14 w-full items-center justify-center bg-background font-mono text-sm transition-colors",
                          active
                            ? "bg-brand-red text-primary-foreground"
                            : "hover:bg-brand-red/15",
                        )}
                      >
                        {formatClock(s.startMinute)}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-3 mono-label-xs text-muted-foreground">
              ALL TIMES EASTERN
            </p>
          </section>
        ) : null}

        {/* ---- 04 DETAILS ----------------------------------------------- */}
        {selectedDate && selectedStart !== null ? (
          <section aria-labelledby="step-details">
            <StepHeading n="04" id="step-details" headingRef={detailsStepRef}>
              Your details
            </StepHeading>

            <form
              action={blockNativeSubmit}
              onSubmit={handleSubmit(onSubmit)}
              noValidate
              className="space-y-6"
            >
              {/* Honeypot. Off-screen rather than display:none - some bots skip
                  hidden fields, and `hidden` can be defeated by a stylesheet. */}
              <div aria-hidden className="absolute left-[-9999px] top-0 h-0 w-0 overflow-hidden">
                <label htmlFor="company_website">Company website</label>
                <input
                  id="company_website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  {...register("_honeypot")}
                />
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="fullName">Name</Label>
                  <Input
                    id="fullName"
                    autoComplete="name"
                    aria-invalid={errors.fullName ? true : undefined}
                    aria-describedby={errors.fullName ? "fullName-error" : undefined}
                    {...register("fullName")}
                  />
                  <FieldErrorText message={errors.fullName?.message} fieldId="fullName" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    aria-invalid={errors.email ? true : undefined}
                    aria-describedby={errors.email ? "email-error" : undefined}
                    {...register("email")}
                  />
                  <FieldErrorText message={errors.email?.message} fieldId="email" />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="phone">Phone</Label>
                <Input
                  id="phone"
                  type="tel"
                  autoComplete="tel"
                  aria-invalid={errors.phone ? true : undefined}
                  aria-describedby={errors.phone ? "phone-error" : undefined}
                  {...register("phone")}
                />
                <FieldErrorText message={errors.phone?.message} fieldId="phone" />
              </div>

              {/*
                Intentionally unassociated. This consent control carries the
                entire TCPA disclosure inside its own label, so there is no
                separate helper text for a description to point at; naming the
                label would repeat the same words twice to a screen reader.
              */}
              <PhoneConsent
                phone={phone}
                checked={phoneConsent}
                onChange={(next) => setValue("phoneConsent", next)}
              />

              <fieldset className="space-y-3">
                <legend className="mono-label-xs mb-2 text-muted-foreground">
                  HOW SHOULD WE MEET?
                </legend>
                <div className="grid gap-px border border-border-strong bg-border-strong sm:grid-cols-3">
                  {meetingPreferences.map((pref) => (
                    <label
                      key={pref}
                      className="flex min-h-12 cursor-pointer items-center gap-3 bg-background px-4 py-3 text-sm transition-colors hover:bg-surface"
                    >
                      <input
                        type="radio"
                        value={pref}
                        className="h-4 w-4 accent-brand-red"
                        {...register("meetingPreference")}
                      />
                      {meetingPreferenceLabels[pref]}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="space-y-2">
                <Label htmlFor="projectLocation">
                  Where is the project? <Optional />
                </Label>
                <Input
                  id="projectLocation"
                  placeholder="Neighborhood or address"
                  aria-invalid={errors.projectLocation ? true : undefined}
                  aria-describedby={errors.projectLocation ? "projectLocation-error" : undefined}
                  {...register("projectLocation")}
                />
                <FieldErrorText
                  message={errors.projectLocation?.message}
                  fieldId="projectLocation"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="topic">
                  What do you want to cover? <Optional />
                </Label>
                <Textarea
                  id="topic"
                  rows={4}
                  placeholder="Three bids to compare, a schedule that is slipping, a scope you are not sure is worth it."
                  aria-invalid={errors.topic ? true : undefined}
                  aria-describedby={errors.topic ? "topic-error" : undefined}
                  {...register("topic")}
                />
                <FieldErrorText message={errors.topic?.message} fieldId="topic" />
              </div>

              {formError ? (
                <p role="alert" className="border border-brand-red px-4 py-3 text-sm text-brand-red">
                  {formError}
                </p>
              ) : null}

              {/*
               * The slot fields have no input of their own, so a validation
               * failure on them used to have nowhere to render and the submit
               * button just went quiet. Surfacing them here means the next
               * person who breaks the slot wiring sees a message instead of
               * silence. Normally invisible: the form only mounts once a date
               * and a time are already chosen.
               */}
              {errors.slotDate || errors.startMinute || errors.kindSlug ? (
                <p role="alert" className="border border-brand-red px-4 py-3 text-sm text-brand-red">
                  {errors.slotDate?.message ??
                    errors.startMinute?.message ??
                    errors.kindSlug?.message}
                </p>
              ) : null}

              <Button type="submit" variant="primary" size="lg" disabled={isSubmitting}>
                {isSubmitting ? "Booking..." : "Confirm this time"}
                {!isSubmitting ? <ArrowRight className="h-4 w-4" /> : null}
              </Button>
            </form>
          </section>
        ) : null}
      </div>

      {/* ---- SUMMARY RAIL ------------------------------------------------ */}
      <aside className="lg:sticky lg:top-8 lg:self-start">
        <div className="border border-border-strong bg-surface">
          <p className="mono-label-xs border-b border-border-strong px-5 py-3 text-muted-foreground">
            YOUR APPOINTMENT
          </p>
          <dl className="divide-y divide-border/60">
            <SummaryRow label="Length" value={kind.label} />
            <SummaryRow
              label="Day"
              value={selectedDate ? formatDayLong(selectedDate) : "Not picked yet"}
              muted={!selectedDate}
            />
            <SummaryRow
              label="Time"
              value={
                selectedStart !== null
                  ? `${formatRange(selectedStart, kind.durationMinutes)} ET`
                  : "Not picked yet"
              }
              muted={selectedStart === null}
            />
          </dl>
        </div>
      </aside>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function StepHeading({
  n,
  id,
  children,
  headingRef,
}: {
  n: string;
  id: string;
  children: React.ReactNode;
  /**
   * Present only on steps that appear in response to a choice. Focus lands
   * here so the next step is where the keyboard already is. `tabIndex={-1}`
   * makes the heading programmatically focusable without adding a tab stop,
   * and `outline-none` keeps a ring off a heading nobody tabbed to.
   */
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  return (
    <div className="mb-6">
      <p className="mono-label-xs mb-2 text-muted-foreground">STEP {n}</p>
      <h2
        id={id}
        ref={headingRef}
        tabIndex={headingRef ? -1 : undefined}
        className="font-display text-[clamp(24px,3.4vw,38px)] outline-none"
      >
        {children}
      </h2>
    </div>
  );
}

function SummaryRow({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="px-5 py-4">
      <dt className="mono-label-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-1 text-base",
          muted ? "text-muted-foreground" : "font-medium text-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function Optional() {
  return <span className="mono-label-xs text-muted-foreground">(OPTIONAL)</span>;
}

/**
 * `role="alert"` announces the message once, at the moment it appears; the `id`
 * is what lets the field POINT at it afterwards. Without the pairing a
 * screen-reader user hears that something is wrong and, on tabbing back to fix
 * it, is told only that the field is invalid, never which rule it broke.
 * Identical contract to the copy in components/leads/lead-form.tsx, which had
 * it and this one did not.
 */
function FieldErrorText({
  message,
  fieldId,
}: {
  message?: string;
  fieldId?: string;
}) {
  if (!message) return null;
  return (
    <p
      id={fieldId ? `${fieldId}-error` : undefined}
      role="alert"
      className="mono-label-xs text-brand-red"
    >
      ⚠ {message}
    </p>
  );
}

/**
 * Blocks the native pre-hydration submit. Identical reasoning to the copy in
 * components/leads/lead-form.tsx: a `<form onSubmit>` with no `action` still
 * performs a native GET if the button is clicked before hydration, putting the
 * name, email and phone into the URL, browser history and every access log in
 * the path. React renders a function action as `javascript:throw`, which kills
 * that default in the static HTML.
 */
function blockNativeSubmit() {
  /* intentionally empty - see comment above */
}
