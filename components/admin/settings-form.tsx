"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateHourlyRate } from "@/lib/actions/settings";
import { formatCentsBare } from "@/lib/invoicing/money";

import {
  blockNativeSubmit,
  FieldError,
  FormError,
  FormNote,
  describedBy,
} from "@/components/invoicing/form-utils";

/**
 * Same raw-string, parse-once-on-submit discipline as the invoicing forms
 * (see components/invoicing/form-utils.tsx) - the input never re-derives its
 * own value from a parsed number while Alex is typing.
 */
export function SettingsForm({ hourlyRateCents }: { hourlyRateCents: number }) {
  const router = useRouter();
  const [hourlyRate, setHourlyRate] = useState(formatCentsBare(hourlyRateCents));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    setSaved(false);

    const result = await updateHourlyRate({ hourlyRate });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={onSubmit}
      className="max-w-sm space-y-5"
      noValidate
    >
      <div className="space-y-1.5">
        <Label htmlFor="hourlyRate">Published hourly rate</Label>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">$</span>
          <Input
            id="hourlyRate"
            aria-describedby={describedBy("hourlyRate-note", fieldErrors.hourlyRate && "hourlyRate-error")}
            aria-invalid={fieldErrors.hourlyRate ? true : undefined}
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
            placeholder="350.00"
            autoComplete="off"
            inputMode="decimal"
          />
          <span className="text-sm text-muted-foreground">/ hr</span>
        </div>
        {/*
         * DEGRADED-002 (REVIEW-NOTE) is CLOSED. This note has
         * now been wrong in both directions, which is the whole point of the
         * two-sided guard in tests/rate-claim-honesty.test.ts:
         *
         *  - It first claimed this number was "on /consulting/rates" and in
         *    "the JSON-LD price search engines read" while every public rate
         *    claim was still a compile-time constant.
         *  - It was then corrected to disclaim the public pages, and that
         *    disclaimer became the lie the day the wiring landed.
         *
         * Both readings cost the same thing: the operator quotes and bills
         * against a published offer he has been told the wrong story about. The
         * pages read getPublishedRate() per request now, so the note says so.
         * If the wiring is ever removed, that test fails rather than this text
         * quietly going stale again.
         */}
        <FormNote id="hourlyRate-note">
          This sets the rate a brand-new engagement starts at, the rate the
          admin screens show, and the rate published on the public pages,
          including the price search engines read. It does not change what an
          existing engagement or a sent invoice bills at — those already have
          their own rate saved.
        </FormNote>
        <FieldError id="hourlyRate-error" messages={fieldErrors.hourlyRate} />
      </div>

      <FormError message={error} />
      {saved ? (
        <p className="text-sm text-brand-blue" role="status">
          Saved. New engagements, the admin screens and the public pages all use
          this rate from the next page load. Existing engagements and sent
          invoices keep the rate they were priced at.
        </p>
      ) : null}

      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? "Saving…" : "Save rate"}
      </Button>
    </form>
  );
}
