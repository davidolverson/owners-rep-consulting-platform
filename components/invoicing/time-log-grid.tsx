"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createTimeEntriesBulk } from "@/lib/actions/time-entries";
import { formatCents, formatHours, multiplyHoursByRate, parseHoursToHundredths, sumCents } from "@/lib/invoicing/money";

import { blockNativeSubmit, FormError, FormNote, inputCls } from "./form-utils";

export type LoggableEngagement = {
  id: string;
  title: string;
  hourlyRateCents: number;
};

type Row = {
  key: number;
  engagementId: string;
  workDate: string;
  hours: string;
  description: string;
};

let nextKey = 1;

function blankRow(engagementId: string, workDate: string): Row {
  return { key: nextKey++, engagementId, workDate, hours: "", description: "" };
}

/**
 * The timesheet, not a CRUD form.
 *
 * Several days go in on one screen and save in ONE transaction, so a bad row on
 * line four does not leave lines one to three half-written. A new row inherits
 * the engagement and the date above it, because logging a week is the normal
 * case and retyping the date five times is how a timesheet stops getting used.
 *
 * The running total is DISPLAY ONLY. Each hours field holds exactly what was
 * typed and is never re-derived by parsing itself - the preview reads the
 * string, it never writes it back.
 */
export function TimeLogGrid({
  engagements,
  defaultEngagementId,
  todayIso,
}: {
  engagements: LoggableEngagement[];
  defaultEngagementId: string;
  /** Today in Anytown, resolved on the server so the container's zone can't shift it. */
  todayIso: string;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => [
    blankRow(defaultEngagementId, todayIso),
    blankRow(defaultEngagementId, todayIso),
    blankRow(defaultEngagementId, todayIso),
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const rateById = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of engagements) map.set(e.id, e.hourlyRateCents);
    return map;
  }, [engagements]);

  const filled = rows.filter(
    (r) => r.hours.trim() !== "" || r.description.trim() !== "",
  );

  const preview = useMemo(() => {
    let hundredths = 0;
    const amounts: number[] = [];
    for (const row of filled) {
      const parsed = parseHoursToHundredths(row.hours);
      if (!parsed.ok) continue;
      hundredths += parsed.value;
      amounts.push(
        multiplyHoursByRate(parsed.value, rateById.get(row.engagementId) ?? 0),
      );
    }
    return { hundredths, cents: sumCents(amounts) };
  }, [filled, rateById]);

  function update(key: number, patch: Partial<Row>) {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function addRow() {
    setRows((current) => {
      const last = current[current.length - 1];
      return [
        ...current,
        blankRow(last?.engagementId ?? defaultEngagementId, last?.workDate ?? todayIso),
      ];
    });
  }

  function removeRow(key: number) {
    setRows((current) =>
      current.length <= 1 ? current : current.filter((row) => row.key !== key),
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    if (filled.length === 0) {
      setError("Fill in at least one row.");
      return;
    }

    setBusy(true);
    const result = await createTimeEntriesBulk({
      entries: filled.map((row) => ({
        engagementId: row.engagementId,
        workDate: row.workDate,
        hours: row.hours,
        description: row.description,
        billable: true,
      })),
    });
    setBusy(false);

    if (!result.ok) {
      setError(result.error);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      return;
    }

    const lastDate = filled[filled.length - 1]!.workDate;
    const lastEngagement = filled[filled.length - 1]!.engagementId;
    setRows([
      blankRow(lastEngagement, lastDate),
      blankRow(lastEngagement, lastDate),
      blankRow(lastEngagement, lastDate),
    ]);
    router.refresh();
  }

  /** entries.2.hours -> the message for row index 2. */
  function errorFor(index: number, field: string): string | undefined {
    return fieldErrors[`${index}.${field}`]?.[0];
  }

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={onSubmit}
      className="space-y-4"
      noValidate
    >
      <ul className="space-y-4">
        {rows.map((row, index) => {
          const filledIndex = filled.indexOf(row);
          const hoursError =
            filledIndex >= 0 ? errorFor(filledIndex, "hours") : undefined;
          const dateError =
            filledIndex >= 0 ? errorFor(filledIndex, "workDate") : undefined;
          const descriptionError =
            filledIndex >= 0 ? errorFor(filledIndex, "description") : undefined;

          return (
            <li
              key={row.key}
              className="rounded-lg border border-border bg-card p-3 sm:p-4"
            >
              <div className="grid gap-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,7rem)_1fr_auto] sm:items-start">
                <div className="space-y-1">
                  <label
                    htmlFor={`workDate-${row.key}`}
                    className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
                  >
                    Date
                  </label>
                  <Input
                    id={`workDate-${row.key}`}
                    type="date"
                    value={row.workDate}
                    max={todayIso}
                    onChange={(e) => update(row.key, { workDate: e.target.value })}
                  />
                  {dateError ? (
                    <p role="alert" className="text-xs text-brand-red">
                      {dateError}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`hours-${row.key}`}
                    className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
                  >
                    Hours
                  </label>
                  <Input
                    id={`hours-${row.key}`}
                    inputMode="decimal"
                    placeholder="1.25"
                    value={row.hours}
                    onChange={(e) => update(row.key, { hours: e.target.value })}
                    autoComplete="off"
                  />
                  {hoursError ? (
                    <p role="alert" className="text-xs text-brand-red">
                      {hoursError}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`description-${row.key}`}
                    className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
                  >
                    What you did
                  </label>
                  <Input
                    id={`description-${row.key}`}
                    value={row.description}
                    onChange={(e) =>
                      update(row.key, { description: e.target.value })
                    }
                    placeholder="Walked the framing with the GC and marked three out-of-plumb studs for correction."
                    autoComplete="off"
                  />
                  {descriptionError ? (
                    <p role="alert" className="text-xs text-brand-red">
                      {descriptionError}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-end justify-end sm:pt-6">
                  <button
                    type="button"
                    onClick={() => removeRow(row.key)}
                    disabled={rows.length <= 1}
                    aria-label={`Remove row ${index + 1}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-40"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </div>

              {engagements.length > 1 ? (
                <div className="mt-3 space-y-1">
                  <label
                    htmlFor={`engagement-${row.key}`}
                    className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
                  >
                    Engagement
                  </label>
                  <select
                    id={`engagement-${row.key}`}
                    value={row.engagementId}
                    onChange={(e) =>
                      update(row.key, { engagementId: e.target.value })
                    }
                    className={inputCls}
                  >
                    {engagements.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.title}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" size="sm" onClick={addRow}>
          <Plus className="h-4 w-4" aria-hidden /> Add row
        </Button>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {filled.length} {filled.length === 1 ? "row" : "rows"} ·{" "}
          <span className="font-medium text-foreground">
            {formatHours(preview.hundredths)} h
          </span>{" "}
          · {formatCents(preview.cents)}
        </p>
      </div>

      <FormError message={error} />
      {/*
        Intentionally unassociated. This describes the whole form, not one
        control, so there is no field for `aria-describedby` to point at and
        attaching it to the nearest input would be a guess that reads wrong.
        It sits in document order where a screen reader reaches it anyway.
      */}
      <FormNote>
        Quarter hours only: 0.25, 0.5, 1.75. You can also type 8:15. Everything
        here saves together or not at all.
      </FormNote>

      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? "Saving…" : "Log time"}
      </Button>
    </form>
  );
}
