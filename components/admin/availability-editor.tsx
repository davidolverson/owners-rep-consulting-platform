"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createAvailabilityException,
  createAvailabilityRule,
  deleteAvailabilityException,
  deleteAvailabilityRule,
  setAvailabilityRuleActive,
} from "@/lib/actions/availability";
import { formatClock, parseHhMm, WEEKDAY_NAMES } from "@/lib/scheduling/time";
import { formatIsoLong } from "@/lib/invoicing/dates";

/**
 * Alex's controls for when he is bookable.
 *
 * TWO CONCEPTS, KEPT VISUALLY SEPARATE BECAUSE THEY BEHAVE DIFFERENTLY:
 *
 *   WEEKLY HOURS  recur forever until switched off. Editing them changes every
 *                 future week, and NEVER touches an appointment already booked
 *                 - see the note on setAvailabilityRuleActive.
 *   ONE-OFF DATES override a single day. A day off, or extra hours.
 *
 * Times are entered as <input type="time">, which hands back "HH:MM" in 24h
 * regardless of the browser's locale display. That string goes through
 * parseHhMm, so a malformed value fails loudly here instead of becoming a
 * nonsense minute count in the database.
 */

type Rule = {
  id: string;
  weekday: number;
  startMinute: number;
  endMinute: number;
  active: boolean;
  label: string | null;
};

type Exception = {
  id: string;
  exceptionDate: string;
  opens: boolean;
  startMinute: number | null;
  endMinute: number | null;
  reason: string | null;
};

export function AvailabilityEditor({
  rules,
  exceptions,
}: {
  rules: Rule[];
  exceptions: Exception[];
}) {
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <WeeklyHours rules={rules} />
      <OneOffDates exceptions={exceptions} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function WeeklyHours({ rules }: { rules: Rule[] }) {
  const router = useRouter();
  const [weekday, setWeekday] = useState("2");
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("17:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setError(null);
    let startMinute: number;
    let endMinute: number;
    try {
      startMinute = parseHhMm(start);
      // "24:00" is not a valid <input type="time"> value, so midnight-as-end
      // arrives as "00:00" and has to be read as the end of the day, not the
      // start of it. Without this a 5 PM to midnight window saves as inverted
      // and the CHECK constraint rejects it with an opaque error.
      endMinute = end === "00:00" ? 1440 : parseHhMm(end);
    } catch {
      setError("Enter both times as a real clock time.");
      return;
    }
    if (startMinute >= endMinute) {
      setError("The end time has to be after the start time.");
      return;
    }

    setBusy(true);
    const result = await createAvailabilityRule({
      weekday: Number(weekday),
      startMinute,
      endMinute,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  const byDay = WEEKDAY_NAMES.map((name, index) => ({
    name,
    index,
    rules: rules.filter((r) => r.weekday === index),
  }));

  return (
    <section className="rounded-lg border border-border bg-card p-5">
      <h2 className="text-base font-semibold">Weekly hours</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        These repeat every week. Turning one off stops new bookings; it never
        cancels an appointment somebody already has.
      </p>

      <ul className="mt-5 divide-y divide-border border-y border-border">
        {byDay.map((day) => (
          <li key={day.index} className="flex items-start gap-4 py-3">
            <span className="w-24 flex-none text-sm font-medium">{day.name}</span>
            <div className="flex-1 space-y-2">
              {day.rules.length === 0 ? (
                <span className="text-sm text-muted-foreground">Not available</span>
              ) : (
                day.rules.map((rule) => (
                  <div key={rule.id} className="flex flex-wrap items-center gap-3">
                    <span
                      className={
                        rule.active
                          ? "text-sm"
                          : "text-sm text-muted-foreground line-through"
                      }
                    >
                      {formatClock(rule.startMinute)} to{" "}
                      {rule.endMinute === 1440 ? "12:00 AM" : formatClock(rule.endMinute)}
                    </span>
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline hover:text-foreground"
                      onClick={async () => {
                        await setAvailabilityRuleActive(rule.id, !rule.active);
                        router.refresh();
                      }}
                    >
                      {rule.active ? "Turn off" : "Turn on"}
                    </button>
                    <button
                      type="button"
                      className="text-xs text-destructive underline"
                      onClick={async () => {
                        await deleteAvailabilityRule(rule.id);
                        router.refresh();
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-5 space-y-3">
        <p className="text-sm font-medium">Add hours</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
          <div className="space-y-1">
            <Label htmlFor="rule-weekday" className="text-xs">
              Day
            </Label>
            <select
              id="rule-weekday"
              value={weekday}
              onChange={(e) => setWeekday(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {WEEKDAY_NAMES.map((name, index) => (
                <option key={name} value={index}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="rule-start" className="text-xs">
              From
            </Label>
            <Input
              id="rule-start"
              type="time"
              step={1800}
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rule-end" className="text-xs">
              To
            </Label>
            <Input
              id="rule-end"
              type="time"
              step={1800}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </div>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="button" onClick={add} disabled={busy}>
          {busy ? "Saving..." : "Add these hours"}
        </Button>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */

function OneOffDates({ exceptions }: { exceptions: Exception[] }) {
  const router = useRouter();
  const [date, setDate] = useState("");
  const [mode, setMode] = useState<"off" | "open">("off");
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("12:00");
  const [reason, setReason] = useState("");
  const [partial, setPartial] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsWindow = mode === "open" || partial;

  async function add() {
    setError(null);
    if (!date) {
      setError("Pick a date.");
      return;
    }

    let startMinute: number | null = null;
    let endMinute: number | null = null;
    if (needsWindow) {
      try {
        startMinute = parseHhMm(start);
        endMinute = end === "00:00" ? 1440 : parseHhMm(end);
      } catch {
        setError("Enter both times as a real clock time.");
        return;
      }
      if (startMinute >= endMinute) {
        setError("The end time has to be after the start time.");
        return;
      }
    }

    setBusy(true);
    const result = await createAvailabilityException({
      exceptionDate: date,
      opens: mode === "open",
      startMinute,
      endMinute,
      reason: reason.trim() || undefined,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setReason("");
    router.refresh();
  }

  return (
    <section className="rounded-lg border border-border bg-card p-5">
      <h2 className="text-base font-semibold">One-off dates</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        A day off, or extra hours on a day your weekly hours do not cover. A day
        marked off wins over everything else on that date.
      </p>

      {exceptions.length === 0 ? (
        <p className="mt-5 text-sm text-muted-foreground">Nothing set.</p>
      ) : (
        <ul className="mt-5 divide-y divide-border border-y border-border">
          {exceptions.map((e) => (
            <li key={e.id} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{formatIsoLong(e.exceptionDate)}</p>
                <p className="text-sm text-muted-foreground">
                  {e.opens ? "Extra hours" : "Off"}
                  {e.startMinute !== null && e.endMinute !== null
                    ? ` · ${formatClock(e.startMinute)} to ${
                        e.endMinute === 1440 ? "12:00 AM" : formatClock(e.endMinute)
                      }`
                    : " · all day"}
                  {e.reason ? ` · ${e.reason}` : ""}
                </p>
              </div>
              <button
                type="button"
                className="flex-none text-xs text-destructive underline"
                onClick={async () => {
                  await deleteAvailabilityException(e.id);
                  router.refresh();
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="exc-date" className="text-xs">
              Date
            </Label>
            <Input
              id="exc-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="exc-mode" className="text-xs">
              What kind
            </Label>
            <select
              id="exc-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as "off" | "open")}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="off">Time off</option>
              <option value="open">Extra hours</option>
            </select>
          </div>
        </div>

        {mode === "off" ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={partial}
              onChange={(e) => setPartial(e.target.checked)}
              className="h-4 w-4"
            />
            Only part of the day
          </label>
        ) : null}

        {needsWindow ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="exc-start" className="text-xs">
                From
              </Label>
              <Input
                id="exc-start"
                type="time"
                step={1800}
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="exc-end" className="text-xs">
                To
              </Label>
              <Input
                id="exc-end"
                type="time"
                step={1800}
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
          </div>
        ) : null}

        <div className="space-y-1">
          <Label htmlFor="exc-reason" className="text-xs">
            Note (just for you)
          </Label>
          <Input
            id="exc-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Thanksgiving, Northport walkthrough"
            maxLength={160}
          />
        </div>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="button" onClick={add} disabled={busy}>
          {busy ? "Saving..." : "Add this date"}
        </Button>
      </div>
    </section>
  );
}
