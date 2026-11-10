"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createInvoiceDraft,
  updateInvoiceDraft,
} from "@/lib/actions/invoices";
import { formatHours } from "@/lib/invoicing/money";

import {
  blockNativeSubmit,
  FieldError,
  FormError,
  FormNote,
  inputCls,
  describedBy,
} from "./form-utils";

export type InvoiceDraftValues = {
  id: string;
  clientId: string;
  title: string;
  termsNetDays: number;
  markupBps: number;
  notes: string | null;
  internalNotes: string | null;
  payToName: string | null;
  payUrl: string | null;
  paymentInstructions: string;
};

export type ClientChoice = {
  id: string;
  displayName: string;
  suggestedMarkupBps: number;
  suggestedTermsNetDays: number;
};

export function InvoiceDraftForm({
  clients,
  existing,
  defaultClientId,
}: {
  clients: ClientChoice[];
  existing?: InvoiceDraftValues;
  defaultClientId?: string;
}) {
  const router = useRouter();

  const initialClient =
    existing?.clientId ?? defaultClientId ?? clients[0]?.id ?? "";
  const [clientId, setClientId] = useState(initialClient);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [termsNetDays, setTermsNetDays] = useState(
    String(
      existing?.termsNetDays ??
        clients.find((c) => c.id === initialClient)?.suggestedTermsNetDays ??
        30,
    ),
  );
  const [markupPercent, setMarkupPercent] = useState(
    formatHours(
      existing?.markupBps ??
        clients.find((c) => c.id === initialClient)?.suggestedMarkupBps ??
        0,
    ),
  );
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [internalNotes, setInternalNotes] = useState(
    existing?.internalNotes ?? "",
  );
  const [payToName, setPayToName] = useState(existing?.payToName ?? "");
  const [payUrl, setPayUrl] = useState(existing?.payUrl ?? "");
  const [paymentInstructions, setPaymentInstructions] = useState(
    existing?.paymentInstructions ?? "",
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  function onClientChange(nextId: string) {
    setClientId(nextId);
    if (existing) return;
    const choice = clients.find((c) => c.id === nextId);
    if (!choice) return;
    // Only a SUGGESTION, and only while creating: the engagement's agreed
    // markup is the sensible starting point, but the invoice owns its own copy
    // from the moment it exists.
    setMarkupPercent(formatHours(choice.suggestedMarkupBps));
    setTermsNetDays(String(choice.suggestedTermsNetDays));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});

    const payload = {
      clientId,
      title,
      termsNetDays: Number(termsNetDays) || 0,
      markupPercent,
      notes,
      internalNotes,
      payToName,
      payUrl,
      paymentInstructions,
    };

    const result = existing
      ? await updateInvoiceDraft(existing.id, payload)
      : await createInvoiceDraft(payload);

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      return;
    }
    router.push(`/admin/invoices/${result.id}`);
    router.refresh();
  }

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={onSubmit}
      className="space-y-5"
      noValidate
    >
      <div className="space-y-1.5">
        <Label htmlFor="invoiceClient">Client</Label>
        <select
          id="invoiceClient"
          // The note only renders when editing, so naming it unconditionally
          // would leave a dangling id pointing at nothing on the create form.
          // This is the exact case describedBy() exists to make expressible.
          aria-describedby={describedBy(
            existing && "invoiceClient-note",
            fieldErrors.clientId && "invoiceClient-error",
          )}
          aria-invalid={fieldErrors.clientId ? true : undefined}
          value={clientId}
          onChange={(e) => onClientChange(e.target.value)}
          className={inputCls}
          disabled={Boolean(existing)}
        >
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.displayName}
            </option>
          ))}
        </select>
        {existing ? (
          <FormNote id="invoiceClient-note">
            The client is fixed once an invoice exists. Delete this draft and
            start a new one if you picked the wrong one.
          </FormNote>
        ) : null}
        <FieldError id="invoiceClient-error" messages={fieldErrors.clientId} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="invoiceTitle">Project line</Label>
        <Input
          id="invoiceTitle"
          aria-describedby={describedBy("invoiceTitle-note", fieldErrors.title && "invoiceTitle-error")}
          aria-invalid={fieldErrors.title ? true : undefined}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Grove Avenue rebuild - owner's representation"
          autoComplete="off"
        />
        <FormNote id="invoiceTitle-note">Prints above the bill-to block.</FormNote>
        <FieldError id="invoiceTitle-error" messages={fieldErrors.title} />
      </div>

      <div className="grid gap-5 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="invoiceTerms">Terms (days)</Label>
          <Input
            id="invoiceTerms"
            aria-describedby={describedBy("invoiceTerms-note", fieldErrors.termsNetDays && "invoiceTerms-error")}
            aria-invalid={fieldErrors.termsNetDays ? true : undefined}
            type="number"
            min={0}
            max={365}
            value={termsNetDays}
            onChange={(e) => setTermsNetDays(e.target.value)}
          />
          <FormNote id="invoiceTerms-note">The due date is worked out when you issue it.</FormNote>
          <FieldError id="invoiceTerms-error" messages={fieldErrors.termsNetDays} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="invoiceMarkup">Expense markup %</Label>
          <Input
            id="invoiceMarkup"
            aria-describedby={describedBy("invoiceMarkup-note", fieldErrors.markupPercent && "invoiceMarkup-error")}
            aria-invalid={fieldErrors.markupPercent ? true : undefined}
            inputMode="decimal"
            value={markupPercent}
            onChange={(e) => setMarkupPercent(e.target.value)}
            autoComplete="off"
          />
          <FormNote id="invoiceMarkup-note">One line, on the expense subtotal.</FormNote>
          <FieldError id="invoiceMarkup-error" messages={fieldErrors.markupPercent} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="payToName">Make cheques out to (optional)</Label>
          <Input
            id="payToName"
            aria-describedby={describedBy(fieldErrors.payToName && "payToName-error")}
            aria-invalid={fieldErrors.payToName ? true : undefined}
            value={payToName}
            onChange={(e) => setPayToName(e.target.value)}
            autoComplete="off"
          />
          <FieldError id="payToName-error" messages={fieldErrors.payToName} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="paymentInstructions">Ways to pay</Label>
        <Textarea
          id="paymentInstructions"
          aria-describedby={describedBy("paymentInstructions-note", fieldErrors.paymentInstructions && "paymentInstructions-error")}
          aria-invalid={fieldErrors.paymentInstructions ? true : undefined}
          rows={3}
          value={paymentInstructions}
          onChange={(e) => setPaymentInstructions(e.target.value)}
          placeholder="Cheque to Acme Advisory, 000 Example Street, Anytown ST. Or ACH - call for details."
        />
        <FormNote id="paymentInstructions-note">
          Prints in the &ldquo;Ways to pay&rdquo; block, and is frozen onto this
          invoice when you issue it - changing your bank details next year will
          never rewrite an invoice you already sent. Leave it empty and the
          invoice tells the client to call you.
        </FormNote>
        <FieldError id="paymentInstructions-error" messages={fieldErrors.paymentInstructions} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="payUrl">Pay link (optional)</Label>
        <Input
          id="payUrl"
          aria-describedby={describedBy("payUrl-note", fieldErrors.payUrl && "payUrl-error")}
          aria-invalid={fieldErrors.payUrl ? true : undefined}
          type="url"
          value={payUrl}
          onChange={(e) => setPayUrl(e.target.value)}
          placeholder="https://..."
          autoComplete="off"
        />
        <FormNote id="payUrl-note">
          If you have somewhere for them to pay online, paste it here and the
          invoice grows a &ldquo;View and pay&rdquo; button.
        </FormNote>
        <FieldError id="payUrl-error" messages={fieldErrors.payUrl} />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="invoiceNotes">Note to the client (optional)</Label>
          <Textarea
            id="invoiceNotes"
            aria-describedby={describedBy("invoiceNotes-note", fieldErrors.notes && "invoiceNotes-error")}
            aria-invalid={fieldErrors.notes ? true : undefined}
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <FormNote id="invoiceNotes-note">This prints.</FormNote>
          <FieldError id="invoiceNotes-error" messages={fieldErrors.notes} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="invoiceInternalNotes">Private note (optional)</Label>
          <Textarea
            id="invoiceInternalNotes"
            aria-describedby={describedBy("invoiceInternalNotes-note", fieldErrors.internalNotes && "invoiceInternalNotes-error")}
            aria-invalid={fieldErrors.internalNotes ? true : undefined}
            rows={3}
            value={internalNotes}
            onChange={(e) => setInternalNotes(e.target.value)}
          />
          <FormNote id="invoiceInternalNotes-note">Never printed. Never sent.</FormNote>
          <FieldError id="invoiceInternalNotes-error" messages={fieldErrors.internalNotes} />
        </div>
      </div>

      <FormError message={error} />

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={busy || !clientId}>
          {busy ? "Saving…" : existing ? "Save changes" : "Start invoice"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() =>
            router.push(existing ? `/admin/invoices/${existing.id}` : "/admin/invoices")
          }
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
