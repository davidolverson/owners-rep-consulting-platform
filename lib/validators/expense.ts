import { z } from "zod";

import {
  dollarsToCents,
  optionalText,
  pastIsoDateField,
  uuidField,
} from "./invoice-fields";

/** Receipts are downscaled client-side by lib/image-downscale.ts before upload. */
export const MAX_RECEIPTS_PER_EXPENSE = 5;
export const MAX_RECEIPT_BYTES = 800_000;
/** Base64 inflates ~4/3; bound the encoded string so a bad client can't OOM us. */
export const MAX_RECEIPT_B64_LEN = Math.ceil((MAX_RECEIPT_BYTES * 4) / 3) + 256;
export const ACCEPTED_RECEIPT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;
export type AcceptedReceiptType = (typeof ACCEPTED_RECEIPT_TYPES)[number];

export const receiptUploadSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  contentType: z.enum(ACCEPTED_RECEIPT_TYPES, {
    message: "Receipts must be JPG, PNG, WebP, or PDF.",
  }),
  byteSize: z
    .number()
    .int()
    .min(1)
    .max(MAX_RECEIPT_BYTES, "That receipt is too large after processing."),
  dataBase64: z
    .string()
    .min(1)
    .max(MAX_RECEIPT_B64_LEN, "That receipt is too large after processing."),
});

export type ReceiptUpload = z.infer<typeof receiptUploadSchema>;

export const expenseInputSchema = z
  .object({
    engagementId: uuidField,
    expenseDate: pastIsoDateField("When was this spent?"),
    /** The prose receipt narrative, as it will print. */
    description: z
      .string()
      .trim()
      .min(3, "Describe the receipt - the client reads this line.")
      .max(2000, "Please trim this under 2,000 characters."),
    vendor: optionalText(120),
    /**
     * Raw dollar string -> CENTS. Negative is allowed (a vendor refund is a row,
     * not a deletion); zero is not - a $0 expense is a data-entry mistake.
     */
    amount: dollarsToCents(),
    /**
     * Per-expense opt-out, so a pass-through permit fee bills at cost while
     * travel carries the agreed markup.
     */
    markupApplies: z.boolean().default(true),
    billable: z.boolean().default(true),
    receipts: z
      .array(receiptUploadSchema)
      .max(MAX_RECEIPTS_PER_EXPENSE, `Attach at most ${MAX_RECEIPTS_PER_EXPENSE} receipts.`)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.amount === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: "Enter the amount from the receipt.",
      });
    }
  })
  .transform((value) => ({
    engagementId: value.engagementId,
    expenseDate: value.expenseDate,
    description: value.description,
    vendor: value.vendor,
    amountCents: value.amount,
    markupApplies: value.markupApplies,
    billable: value.billable,
    receipts: value.receipts ?? [],
  }));

export type ExpenseInput = z.infer<typeof expenseInputSchema>;
