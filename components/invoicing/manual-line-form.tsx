"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addManualLine, removeManualLine } from "@/lib/actions/invoices";

import {
  blockNativeSubmit,
  FieldError,
  FormError,
  FormNote,
  inputCls,
  describedBy,
} from "./form-utils";

/**
 * A discount or a one-off adjustment. Both are ordinary money-carrying rows, so
 * the invoice total stays exactly the sum of its printed lines.
 */
export function ManualLineForm({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<"discount" | "adjustment">("adjustment");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [open, setOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});

    const result = await addManualLine({
      invoiceId,
      kind,
      label,
      description: label,
      amount,
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      return;
    }
    setLabel("");
    setAmount("");
    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Add a discount or adjustment
      </Button>
    );
  }

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={onSubmit}
      className="space-y-4 rounded-lg border border-border bg-card p-4"
      noValidate
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="lineKind">Type</Label>
          <select
            id="lineKind"
            value={kind}
            onChange={(e) =>
              setKind(e.target.value === "discount" ? "discount" : "adjustment")
            }
            className={inputCls}
          >
            <option value="adjustment">Adjustment</option>
            <option value="discount">Discount</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lineLabel">What it is</Label>
          <Input
            id="lineLabel"
            aria-describedby={describedBy(fieldErrors.label && "lineLabel-error")}
            aria-invalid={fieldErrors.label ? true : undefined}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Goodwill credit for the delayed inspection"
            autoComplete="off"
          />
          <FieldError id="lineLabel-error" messages={fieldErrors.label} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lineAmount">Amount</Label>
          <Input
            id="lineAmount"
            aria-describedby={describedBy("lineAmount-note", fieldErrors.amount && "lineAmount-error")}
            aria-invalid={fieldErrors.amount ? true : undefined}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={kind === "discount" ? "-250.00" : "125.00"}
            autoComplete="off"
          />
          <FieldError id="lineAmount-error" messages={fieldErrors.amount} />
        </div>
      </div>

      <FormNote id="lineAmount-note">A discount is entered as a negative amount.</FormNote>
      <FormError message={error} />

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" size="sm" disabled={busy}>
          {busy ? "Adding…" : "Add line"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function RemoveManualLineButton({
  invoiceId,
  lineId,
}: {
  invoiceId: string;
  lineId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function onRemove() {
    setBusy(true);
    await removeManualLine(invoiceId, lineId);
    setBusy(false);
    router.refresh();
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={onRemove}
      disabled={busy}
      aria-label="Remove this line"
      className="text-brand-red hover:text-brand-red"
    >
      Remove
    </Button>
  );
}
