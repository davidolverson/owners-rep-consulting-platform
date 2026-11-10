"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { deletePayment, recordPayment } from "@/lib/actions/invoices";
import { formatCentsBare } from "@/lib/invoicing/money";
import { paymentMethodLabels, paymentMethods } from "@/lib/validators/invoice";

import {
  blockNativeSubmit,
  FieldError,
  FormError,
  FormNote,
  inputCls,
  describedBy,
} from "./form-utils";

/**
 * Recording a payment is the ONLY way an invoice becomes paid. There is no
 * status dropdown, which is what makes "marked paid, nothing received"
 * impossible to represent.
 *
 * A bounced cheque goes in as a NEGATIVE payment - a reversal row - rather than
 * a deletion, so the history still shows what happened.
 */
export function PaymentForm({
  invoiceId,
  balanceDueCents,
  todayIso,
}: {
  invoiceId: string;
  balanceDueCents: number;
  todayIso: string;
}) {
  const router = useRouter();
  const [receivedDate, setReceivedDate] = useState(todayIso);
  const [amount, setAmount] = useState(
    balanceDueCents > 0 ? formatCentsBare(balanceDueCents) : "",
  );
  const [method, setMethod] = useState<string>("check");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});

    const result = await recordPayment({
      invoiceId,
      receivedDate,
      amount,
      method,
      reference,
      note,
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      return;
    }
    setAmount("");
    setReference("");
    setNote("");
    router.refresh();
  }

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={onSubmit}
      className="space-y-4"
      noValidate
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="receivedDate">Received</Label>
          <Input
            id="receivedDate"
            aria-describedby={describedBy(fieldErrors.receivedDate && "receivedDate-error")}
            aria-invalid={fieldErrors.receivedDate ? true : undefined}
            type="date"
            max={todayIso}
            value={receivedDate}
            onChange={(e) => setReceivedDate(e.target.value)}
          />
          <FieldError id="receivedDate-error" messages={fieldErrors.receivedDate} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="paymentAmount">Amount</Label>
          <Input
            id="paymentAmount"
            aria-describedby={describedBy("paymentAmount-note", fieldErrors.amount && "paymentAmount-error")}
            aria-invalid={fieldErrors.amount ? true : undefined}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoComplete="off"
          />
          <FormNote id="paymentAmount-note">A bounced cheque goes in as a negative, e.g. -500.00</FormNote>
          <FieldError id="paymentAmount-error" messages={fieldErrors.amount} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="paymentMethod">How</Label>
          <select
            id="paymentMethod"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className={inputCls}
          >
            {paymentMethods.map((m) => (
              <option key={m} value={m}>
                {paymentMethodLabels[m]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="paymentReference">Reference (optional)</Label>
          <Input
            id="paymentReference"
            aria-describedby={describedBy(fieldErrors.reference && "paymentReference-error")}
            aria-invalid={fieldErrors.reference ? true : undefined}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="Cheque no. 1042"
            autoComplete="off"
          />
          <FieldError id="paymentReference-error" messages={fieldErrors.reference} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="paymentNote">Note (optional)</Label>
        <Textarea
          id="paymentNote"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      <FormError message={error} />

      <Button type="submit" variant="primary" size="sm" disabled={busy}>
        {busy ? "Saving…" : "Record payment"}
      </Button>
    </form>
  );
}

export function DeletePaymentButton({
  invoiceId,
  paymentId,
}: {
  invoiceId: string;
  paymentId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onDelete() {
    if (
      !window.confirm(
        "Remove this payment? If a cheque bounced, record a negative payment instead so the history still shows it.",
      )
    ) {
      return;
    }
    setBusy(true);
    await deletePayment(invoiceId, paymentId);
    setBusy(false);
    router.refresh();
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={onDelete}
      disabled={busy}
      className="text-brand-red hover:text-brand-red"
    >
      Remove
    </Button>
  );
}
