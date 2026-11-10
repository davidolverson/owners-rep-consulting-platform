"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createEngagement,
  updateEngagement,
} from "@/lib/actions/engagements";
// Direct module imports, never the "@/lib/invoicing" barrel: the barrel pulls
// in token.ts, which imports node:crypto and cannot be bundled for a browser.
import { formatCentsBare, formatHours } from "@/lib/invoicing/money";
import {
  engagementStatuses,
  engagementStatusLabels,
} from "@/lib/validators/engagement";

import {
  blockNativeSubmit,
  FieldError,
  FormError,
  FormNote,
  inputCls,
  describedBy,
} from "./form-utils";

export type EngagementFormValues = {
  id: string;
  title: string;
  code: string | null;
  description: string | null;
  hourlyRateCents: number;
  expenseMarkupBps: number;
  defaultTermsNetDays: number;
  status: (typeof engagementStatuses)[number];
  startDate: string | null;
  endDate: string | null;
};

/**
 * Money and percentages are RAW STRINGS the whole way to the server action.
 * Nothing here parses the field to re-derive its own value while someone is
 * typing - that is exactly how a controlled money input eats the decimal point
 * and turns "22.50" into $2,250. The single parse happens once, on the server,
 * in the Zod validator, and three decimal places is an error rather than a
 * silent round.
 */
export function EngagementForm({
  clientId,
  clientName,
  existing,
  defaultRateCents,
}: {
  clientId: string;
  clientName: string;
  existing?: EngagementFormValues;
  /**
   * The live published rate a brand-new engagement should start at, or null
   * when it could not be confirmed.
   *
   * NULL MEANS BLANK, NOT "USE THE CODED DEFAULT". This component used to fall
   * back to DEFAULT_HOURLY_RATE_CENTS, which quietly made it a second rate
   * source: with the settings read failing, the form would prefill $350 and
   * the operator would create a binding engagement priced from a guess. If the
   * rate cannot be confirmed, the field starts empty and gets typed.
   */
  defaultRateCents?: number | null;
}) {
  const router = useRouter();

  const [title, setTitle] = useState(existing?.title ?? "");
  const [code, setCode] = useState(existing?.code ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [hourlyRate, setHourlyRate] = useState(() => {
    if (existing) return formatCentsBare(existing.hourlyRateCents);
    return defaultRateCents == null ? "" : formatCentsBare(defaultRateCents);
  });
  const [markupPercent, setMarkupPercent] = useState(
    existing ? formatHours(existing.expenseMarkupBps) : "0",
  );
  const [termsNetDays, setTermsNetDays] = useState(
    String(existing?.defaultTermsNetDays ?? 30),
  );
  /**
   * New engagements start as drafts, not active. The jurisdiction review points
   * at an engagement id, so the engagement has to exist before it can be
   * screened; defaulting to active just means every create is refused by the
   * gate and the operator has to work out why. Draft, review, activate.
   */
  const [status, setStatus] = useState<string>(existing?.status ?? "draft");
  const [startDate, setStartDate] = useState(existing?.startDate ?? "");
  const [endDate, setEndDate] = useState(existing?.endDate ?? "");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const backHref = existing
    ? `/admin/clients/${clientId}/engagements/${existing.id}`
    : `/admin/clients/${clientId}`;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});

    const payload = {
      clientId,
      title,
      code,
      description,
      hourlyRate,
      markupPercent,
      defaultTermsNetDays: Number(termsNetDays) || 0,
      status,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
    };

    const result = existing
      ? await updateEngagement(existing.id, payload)
      : await createEngagement(payload);

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      return;
    }
    router.push(`/admin/clients/${clientId}/engagements/${result.id}`);
    router.refresh();
  }

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={onSubmit}
      className="space-y-5"
      noValidate
    >
      <p className="text-sm text-muted-foreground">
        For <span className="font-medium text-foreground">{clientName}</span>.
      </p>

      <div className="space-y-1.5">
        <Label htmlFor="title">Engagement name</Label>
        <Input
          id="title"
          aria-describedby={describedBy("title-note", fieldErrors.title && "title-error")}
          aria-invalid={fieldErrors.title ? true : undefined}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Owner's rep - Grove Avenue rebuild"
          autoComplete="off"
        />
        <FormNote id="title-note">
          This prints in the &ldquo;Product or service&rdquo; column on the
          invoice, so write it the way the client would recognise it.
        </FormNote>
        <FieldError id="title-error" messages={fieldErrors.title} />
      </div>

      <div className="grid gap-5 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="hourlyRate">Hourly rate</Label>
          <Input
            id="hourlyRate"
            aria-describedby={describedBy("hourlyRate-note", fieldErrors.hourlyRate && "hourlyRate-error")}
            aria-invalid={fieldErrors.hourlyRate ? true : undefined}
            inputMode="decimal"
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
            placeholder={
              defaultRateCents == null
                ? "Enter the rate"
                : formatCentsBare(defaultRateCents)
            }
            autoComplete="off"
          />
          <FormNote id="hourlyRate-note">
            {defaultRateCents == null
              ? "Dollars per hour. Your published rate could not be read just now, so type the rate you mean rather than trusting a prefilled one."
              : `Dollars per hour. Your published rate is ${formatCentsBare(defaultRateCents)}.`}
          </FormNote>
          <FieldError id="hourlyRate-error" messages={fieldErrors.hourlyRate} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="markupPercent">Expense markup %</Label>
          <Input
            id="markupPercent"
            aria-describedby={describedBy("markupPercent-note", fieldErrors.markupPercent && "markupPercent-error")}
            aria-invalid={fieldErrors.markupPercent ? true : undefined}
            inputMode="decimal"
            value={markupPercent}
            onChange={(e) => setMarkupPercent(e.target.value)}
            placeholder="0"
            autoComplete="off"
          />
          <FormNote id="markupPercent-note">
            Leave at 0 unless this client agreed to a markup on reimbursable
            expenses.
          </FormNote>
          <FieldError id="markupPercent-error" messages={fieldErrors.markupPercent} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="termsNetDays">Payment terms (days)</Label>
          <Input
            id="termsNetDays"
            aria-describedby={describedBy("termsNetDays-note", fieldErrors.defaultTermsNetDays && "termsNetDays-error")}
            aria-invalid={fieldErrors.defaultTermsNetDays ? true : undefined}
            type="number"
            min={0}
            max={365}
            value={termsNetDays}
            onChange={(e) => setTermsNetDays(e.target.value)}
          />
          <FormNote id="termsNetDays-note">30 means Net 30.</FormNote>
          <FieldError id="termsNetDays-error" messages={fieldErrors.defaultTermsNetDays} />
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor="code">Code (optional)</Label>
          <Input
            id="code"
            aria-describedby={describedBy(fieldErrors.code && "code-error")}
            aria-invalid={fieldErrors.code ? true : undefined}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ENG-004"
            autoComplete="off"
          />
          <FieldError id="code-error" messages={fieldErrors.code} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="status">Status</Label>
          <select
            id="status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className={inputCls}
          >
            {engagementStatuses.map((s) => (
              <option key={s} value={s}>
                {engagementStatusLabels[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="startDate">Start (optional)</Label>
          <Input
            id="startDate"
            aria-describedby={describedBy(fieldErrors.startDate && "startDate-error")}
            aria-invalid={fieldErrors.startDate ? true : undefined}
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
          <FieldError id="startDate-error" messages={fieldErrors.startDate} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="endDate">End (optional)</Label>
          <Input
            id="endDate"
            aria-describedby={describedBy(fieldErrors.endDate && "endDate-error")}
            aria-invalid={fieldErrors.endDate ? true : undefined}
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
          <FieldError id="endDate-error" messages={fieldErrors.endDate} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="description">Scope notes (optional)</Label>
        <Textarea
          id="description"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <FormError message={error} />

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : existing ? "Save changes" : "Add engagement"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.push(backHref)}>
          Cancel
        </Button>
      </div>

      {existing ? (
        <p className="text-xs text-muted-foreground">
          Changing the rate or the markup affects work invoiced from now on.
          Invoices you have already issued keep the figures they were issued
          with - that is deliberate, and it is why a client can trust a document
          you sent them last year.
        </p>
      ) : null}
    </form>
  );
}
