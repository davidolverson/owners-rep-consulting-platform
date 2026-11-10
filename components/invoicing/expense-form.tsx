"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createExpense } from "@/lib/actions/expenses";
import { downscaleImage } from "@/lib/image-downscale";
import {
  ACCEPTED_RECEIPT_TYPES,
  MAX_RECEIPT_BYTES,
  MAX_RECEIPTS_PER_EXPENSE,
} from "@/lib/validators/expense";

import {
  blockNativeSubmit,
  checkboxCls,
  FieldError,
  FormError,
  FormNote,
  inputCls,
  describedBy,
} from "./form-utils";

type PendingReceipt = {
  key: number;
  filename: string;
  contentType: string;
  byteSize: number;
  dataBase64: string;
};

let nextKey = 1;

/**
 * base64 inflates 4/3 and carries 0-2 bytes of padding. The server validates
 * this again; computing it here is what lets the form refuse an oversized
 * receipt before it rides a server action across the wire.
 */
function base64ByteSize(b64: string): number {
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(1, Math.floor((b64.length * 3) / 4) - padding);
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });
}

/**
 * Log one reimbursable expense, with its receipt.
 *
 * Receipts reuse the existing base64-in-Postgres pattern (the same one the lead
 * photos use) and the existing client-side downscaler. No object storage, no
 * new environment variable, and deliberately NOT the public /api/media route -
 * a client's hotel receipt must not be publishable.
 */
export function ExpenseForm({
  engagements,
  defaultEngagementId,
  defaultMarkupApplies,
  todayIso,
}: {
  engagements: { id: string; title: string }[];
  defaultEngagementId: string;
  /** Reflects whether this engagement actually agreed a markup. */
  defaultMarkupApplies: boolean;
  todayIso: string;
}) {
  const router = useRouter();

  const [engagementId, setEngagementId] = useState(defaultEngagementId);
  const [expenseDate, setExpenseDate] = useState(todayIso);
  const [description, setDescription] = useState("");
  const [vendor, setVendor] = useState("");
  const [amount, setAmount] = useState("");
  const [markupApplies, setMarkupApplies] = useState(defaultMarkupApplies);
  const [billable, setBillable] = useState(true);
  const [receipts, setReceipts] = useState<PendingReceipt[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setError(null);

    const room = MAX_RECEIPTS_PER_EXPENSE - receipts.length;
    if (room <= 0) {
      setError(`You can attach up to ${MAX_RECEIPTS_PER_EXPENSE} receipts.`);
      return;
    }

    const accepted: PendingReceipt[] = [];
    for (const file of files.slice(0, room)) {
      try {
        if (file.type === "application/pdf") {
          const dataBase64 = await readAsBase64(file);
          const byteSize = base64ByteSize(dataBase64);
          if (byteSize > MAX_RECEIPT_BYTES) {
            setError(`${file.name} is too large. PDFs must be under 800 KB.`);
            continue;
          }
          accepted.push({
            key: nextKey++,
            filename: file.name.slice(0, 255),
            contentType: "application/pdf",
            byteSize,
            dataBase64,
          });
          continue;
        }
        if (!file.type.startsWith("image/")) {
          setError(`${file.name} isn't a photo or a PDF.`);
          continue;
        }
        const photo = await downscaleImage(file);
        const byteSize = base64ByteSize(photo.dataBase64);
        if (byteSize > MAX_RECEIPT_BYTES) {
          setError(`${file.name} is still too large after processing.`);
          continue;
        }
        accepted.push({
          key: nextKey++,
          filename: photo.filename,
          contentType: photo.contentType,
          byteSize,
          dataBase64: photo.dataBase64,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not read that file.");
      }
    }

    if (accepted.length > 0) setReceipts((current) => [...current, ...accepted]);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});

    const result = await createExpense({
      engagementId,
      expenseDate,
      description,
      vendor,
      amount,
      markupApplies,
      billable,
      receipts: receipts.map((receipt) => ({
        filename: receipt.filename,
        contentType: receipt.contentType,
        byteSize: receipt.byteSize,
        dataBase64: receipt.dataBase64,
      })),
    });

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      return;
    }

    setDescription("");
    setVendor("");
    setAmount("");
    setReceipts([]);
    router.refresh();
  }

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={onSubmit}
      className="space-y-5"
      noValidate
    >
      <div className="grid gap-5 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="expenseDate">Date</Label>
          <Input
            id="expenseDate"
            aria-describedby={describedBy(fieldErrors.expenseDate && "expenseDate-error")}
            aria-invalid={fieldErrors.expenseDate ? true : undefined}
            type="date"
            max={todayIso}
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
          />
          <FieldError id="expenseDate-error" messages={fieldErrors.expenseDate} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="amount">Amount</Label>
          <Input
            id="amount"
            aria-describedby={describedBy("amount-note", fieldErrors.amount && "amount-error")}
            aria-invalid={fieldErrors.amount ? true : undefined}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="118.40"
            autoComplete="off"
          />
          <FormNote id="amount-note">
            Exactly what the receipt says. A refund goes in as a negative.
          </FormNote>
          <FieldError id="amount-error" messages={fieldErrors.amount} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="vendor">Vendor (optional)</Label>
          <Input
            id="vendor"
            aria-describedby={describedBy(fieldErrors.vendor && "vendor-error")}
            aria-invalid={fieldErrors.vendor ? true : undefined}
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
            autoComplete="off"
          />
          <FieldError id="vendor-error" messages={fieldErrors.vendor} />
        </div>
      </div>

      {engagements.length > 1 ? (
        <div className="space-y-1.5 sm:max-w-sm">
          <Label htmlFor="expenseEngagement">Engagement</Label>
          <select
            id="expenseEngagement"
            value={engagementId}
            onChange={(e) => setEngagementId(e.target.value)}
            className={inputCls}
          >
            {engagements.map((eng) => (
              <option key={eng.id} value={eng.id}>
                {eng.title}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="expenseDescription">What it was for</Label>
        <Textarea
          id="expenseDescription"
          aria-describedby={describedBy("expenseDescription-note", fieldErrors.description && "expenseDescription-error")}
          aria-invalid={fieldErrors.description ? true : undefined}
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Two nights lodging in a neighboring city for the pre-construction walkthrough and the county permit meeting."
        />
        <FormNote id="expenseDescription-note">The client reads this line on the invoice.</FormNote>
        <FieldError id="expenseDescription-error" messages={fieldErrors.description} />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:gap-8">
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={markupApplies}
            onChange={(e) => setMarkupApplies(e.target.checked)}
            className={checkboxCls}
          />
          Markup applies to this one
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={billable}
            onChange={(e) => setBillable(e.target.checked)}
            className={checkboxCls}
          />
          Bill this to the client
        </label>
      </div>

      <div className="space-y-2">
        <Label htmlFor="receipts">Receipt (optional)</Label>
        <input
          id="receipts"
          aria-describedby="receipts-note"
          type="file"
          multiple
          accept={ACCEPTED_RECEIPT_TYPES.join(",")}
          onChange={onPickFiles}
          className="block h-11 w-full cursor-pointer text-sm file:mr-3 file:h-9 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-card file:px-3 file:text-sm"
        />
        <FormNote id="receipts-note">
          Photos are shrunk in your browser before upload. Up to{" "}
          {MAX_RECEIPTS_PER_EXPENSE} per expense.
        </FormNote>
        {receipts.length > 0 ? (
          <ul className="space-y-1">
            {receipts.map((receipt) => (
              <li
                key={receipt.key}
                className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm"
              >
                <span className="truncate">{receipt.filename}</span>
                <button
                  type="button"
                  aria-label={`Remove ${receipt.filename}`}
                  onClick={() =>
                    setReceipts((current) =>
                      current.filter((r) => r.key !== receipt.key),
                    )
                  }
                  className="inline-flex h-8 w-8 flex-none items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <FormError message={error} />

      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? "Saving…" : "Log expense"}
      </Button>
    </form>
  );
}
