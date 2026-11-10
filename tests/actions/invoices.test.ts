import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What these tests are for.
 *
 * 1. NO FLOAT EVER REACHES THE DATABASE. Every money and hours field is typed
 *    as a raw string and parsed exactly once, in the validator. If a parse ever
 *    starts returning 12.5 instead of 1250, this file goes red.
 * 2. A DRAFT CANNOT BE SENT. A draft has no number and no link, so there is
 *    nothing honest to email.
 * 3. THE AUTH GATE IS THE FIRST STATEMENT of every action, before any parse and
 *    before any database call.
 *
 * Mock preamble copied from tests/actions/submit-lead.test.ts. The top-level
 * `await import` AFTER the vi.mock calls is load-bearing.
 */

type Row = Record<string, unknown>;

/** One recorded UPDATE, with the table object it was aimed at. */
type Write = { table: unknown; values: Row };

const insertedValues: Row[] = [];
const updatedValues: Row[] = [];
/** The same updates, but carrying which table each one hit. */
const updateWrites: Write[] = [];
let selectRows: Row[] = [];
let authed = true;

const sendInvoiceEmail = vi.fn(async () => true);

/**
 * The query surface, shared by `db` and by the `tx` handed to a transaction
 * callback, so an action that moves a write inside a transaction stays visible
 * to these tests instead of silently recording nothing.
 */
const query = {
  insert: () => ({
    values: (v: Row) => {
      insertedValues.push(v);
      return {
        returning: async () => [{ id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" }],
      };
    },
  }),
  select: () => ({
    from: () => ({
      where: () => ({ limit: async () => selectRows }),
      innerJoin: () => ({
        where: () => ({ limit: async () => selectRows }),
      }),
    }),
  }),
  update: (table: unknown) => ({
    set: (v: Row) => ({
      where: async () => {
        updatedValues.push(v);
        updateWrites.push({ table, values: v });
        return [];
      },
    }),
  }),
};

vi.mock("@/lib/db", () => ({
  db: {
    ...query,
    transaction: async (fn: (tx: typeof query) => Promise<unknown>) => fn(query),
  },
}));

vi.mock("@/lib/auth/session", () => ({
  requireSession: async () => {
    if (!authed) throw new Error("Unauthorized");
    return { user: { id: "u1", email: "admin@example.com" } };
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

vi.mock("@/lib/notify-invoice", () => ({
  sendInvoiceEmail: () => sendInvoiceEmail(),
}));

const {
  createInvoiceDraft,
  emailInvoice,
  voidInvoice,
  duplicateInvoice,
} = await import("@/lib/actions/invoices");

const { expenses, invoiceLineItems, invoices, timeEntries } = await import(
  "@/lib/db/schema/invoicing"
);

/** The values written to one table, by table identity rather than by order. */
function writesTo(table: unknown): Row[] {
  return updateWrites.filter((w) => w.table === table).map((w) => w.values);
}

const CLIENT_ID = "11111111-2222-4333-8444-555555555555";
const INVOICE_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

const draft = {
  clientId: CLIENT_ID,
  title: "Grove Avenue rebuild - owner's representation",
  termsNetDays: 30,
  markupPercent: "12",
  notes: "",
  internalNotes: "",
  payToName: "",
  payUrl: "",
  paymentInstructions: "",
};

describe("invoice actions", () => {
  beforeEach(() => {
    insertedValues.length = 0;
    updatedValues.length = 0;
    updateWrites.length = 0;
    selectRows = [{ id: CLIENT_ID }];
    authed = true;
    sendInvoiceEmail.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("the auth gate is the first statement", () => {
    it("refuses createInvoiceDraft with no session, and writes nothing", async () => {
      authed = false;
      await expect(createInvoiceDraft(draft)).rejects.toThrow("Unauthorized");
      expect(insertedValues).toHaveLength(0);
    });

    it("refuses voidInvoice with no session, even with a bad reason", async () => {
      authed = false;
      await expect(voidInvoice(INVOICE_ID, "")).rejects.toThrow("Unauthorized");
      expect(updatedValues).toHaveLength(0);
    });

    it("refuses duplicateInvoice with no session", async () => {
      authed = false;
      await expect(duplicateInvoice(INVOICE_ID)).rejects.toThrow("Unauthorized");
      expect(insertedValues).toHaveLength(0);
    });
  });

  describe("no float ever reaches the database", () => {
    it("writes the markup as integer basis points, not a percent", async () => {
      const result = await createInvoiceDraft({ ...draft, markupPercent: "12" });
      expect(result.ok).toBe(true);
      expect(insertedValues[0]!.markupBps).toBe(1200);
    });

    it("keeps a fractional percent exact: 12.5% is 1250 bps", async () => {
      await createInvoiceDraft({ ...draft, markupPercent: "12.5" });
      expect(insertedValues[0]!.markupBps).toBe(1250);
    });

    it("every numeric column written is an integer", async () => {
      await createInvoiceDraft({ ...draft, markupPercent: "7.25" });
      const row = insertedValues[0]!;
      for (const [key, value] of Object.entries(row)) {
        if (typeof value === "number") {
          expect(
            Number.isInteger(value),
            `${key} was written as ${value}, which is not an integer`,
          ).toBe(true);
        }
      }
    });

    it("REFUSES three decimal places rather than silently rounding them", async () => {
      const result = await createInvoiceDraft({
        ...draft,
        markupPercent: "12.555",
      });
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error("expected a failure");
      expect(result.fieldErrors?.markupPercent?.[0]).toBeTruthy();
      expect(insertedValues).toHaveLength(0);
    });

    it("refuses a markup above 100%", async () => {
      const result = await createInvoiceDraft({ ...draft, markupPercent: "150" });
      expect(result.ok).toBe(false);
      expect(insertedValues).toHaveLength(0);
    });
  });

  describe("draft hygiene", () => {
    it("starts with no number, no link and no dates", async () => {
      await createInvoiceDraft(draft);
      const row = insertedValues[0]!;
      expect(row.number).toBeUndefined();
      expect(row.numberSeq).toBeUndefined();
      expect(row.publicToken).toBeUndefined();
      expect(row.issueDate).toBeUndefined();
      expect(row.dueDate).toBeUndefined();
    });

    it("refuses a pay link that is not https", async () => {
      const result = await createInvoiceDraft({
        ...draft,
        payUrl: "http://example.com/pay",
      });
      expect(result.ok).toBe(false);
      expect(insertedValues).toHaveLength(0);
    });

    it("refuses to start an invoice for a client that no longer exists", async () => {
      selectRows = [];
      const result = await createInvoiceDraft(draft);
      expect(result.ok).toBe(false);
      expect(insertedValues).toHaveLength(0);
    });
  });

  describe("a draft can never be sent", () => {
    it("refuses to email a draft, and calls the mailer zero times", async () => {
      selectRows = [
        {
          invoice: {
            id: INVOICE_ID,
            status: "draft",
            clientId: CLIENT_ID,
            number: null,
            publicToken: null,
            billToEmail: null,
          },
          client: { contactName: "Marie Curie", email: "billing@example.com" },
        },
      ];

      const result = await emailInvoice(INVOICE_ID);
      expect(result.ok).toBe(false);
      expect(sendInvoiceEmail).not.toHaveBeenCalled();
      expect(updatedValues).toHaveLength(0);
    });

    it("refuses a draft even if it somehow carries a number and a token", async () => {
      // Isolates the STATUS check specifically. Without this the previous test
      // would still pass with the draft guard deleted, because a real draft has
      // no token either - and a test that passes for the wrong reason is not a
      // test.
      selectRows = [
        {
          invoice: {
            id: INVOICE_ID,
            status: "draft",
            clientId: CLIENT_ID,
            number: "AA-1001",
            publicToken: "x".repeat(43),
            billToEmail: "billing@example.com",
          },
          client: { contactName: "Marie Curie", email: "billing@example.com" },
        },
      ];

      const result = await emailInvoice(INVOICE_ID);
      expect(result.ok).toBe(false);
      expect(sendInvoiceEmail).not.toHaveBeenCalled();
      expect(updatedValues).toHaveLength(0);
    });

    it("refuses to email an issued invoice whose link has been switched off", async () => {
      selectRows = [
        {
          invoice: {
            id: INVOICE_ID,
            status: "issued",
            clientId: CLIENT_ID,
            number: "AA-1001",
            publicToken: null,
            billToEmail: "billing@example.com",
          },
          client: { contactName: "Marie Curie", email: "billing@example.com" },
        },
      ];

      const result = await emailInvoice(INVOICE_ID);
      expect(result.ok).toBe(false);
      expect(sendInvoiceEmail).not.toHaveBeenCalled();
    });

    it("refuses to email a void invoice", async () => {
      selectRows = [
        {
          invoice: {
            id: INVOICE_ID,
            status: "void",
            clientId: CLIENT_ID,
            number: "AA-1001",
            publicToken: "x".repeat(43),
            billToEmail: "billing@example.com",
          },
          client: { contactName: "Marie Curie", email: "billing@example.com" },
        },
      ];

      const result = await emailInvoice(INVOICE_ID);
      expect(result.ok).toBe(false);
      expect(sendInvoiceEmail).not.toHaveBeenCalled();
    });

    it("refuses an override address that is not an address", async () => {
      const result = await emailInvoice(INVOICE_ID, "not-an-email");
      expect(result.ok).toBe(false);
      expect(sendInvoiceEmail).not.toHaveBeenCalled();
    });
  });

  describe("voiding", () => {
    it("insists on a reason, before touching the database", async () => {
      const result = await voidInvoice(INVOICE_ID, "  ");
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
      expect(updatedValues).toHaveLength(0);
    });

    it("revokes the client's link in the same write that voids it", async () => {
      selectRows = [{ status: "issued", clientId: CLIENT_ID }];
      const result = await voidInvoice(INVOICE_ID, "Duplicate of AA-1002.");
      expect(result.ok).toBe(true);
      const row = updatedValues[0]!;
      expect(row.status).toBe("void");
      expect(row.publicToken).toBeNull();
      expect(row.voidReason).toBe("Duplicate of AA-1002.");
    });

    it("refuses to void something that is already void", async () => {
      selectRows = [{ status: "void", clientId: CLIENT_ID }];
      const result = await voidInvoice(INVOICE_ID, "Changed my mind.");
      expect(result.ok).toBe(false);
      expect(updatedValues).toHaveLength(0);
    });

    /**
     * Regression: voiding used to write only the `invoices` row, which stranded
     * every hour and receipt it covered. Those rows kept `invoice_id` pointing
     * at a void document, so they never came back as unbilled, could not be
     * edited or deleted, and could not be put on the replacement invoice.
     */
    it("releases the time and expenses it covered back to unbilled", async () => {
      selectRows = [{ status: "issued", clientId: CLIENT_ID }];
      const result = await voidInvoice(INVOICE_ID, "Wrong engagement.");
      expect(result.ok).toBe(true);

      const timeWrite = writesTo(timeEntries)[0];
      expect(timeWrite, "time entries were never released").toBeDefined();
      expect(timeWrite!.invoiceId).toBeNull();
      expect(timeWrite!.invoicedAt).toBeNull();

      const expenseWrite = writesTo(expenses)[0];
      expect(expenseWrite, "expenses were never released").toBeDefined();
      expect(expenseWrite!.invoiceId).toBeNull();
      expect(expenseWrite!.invoicedAt).toBeNull();
    });

    /**
     * Regression: the source pointers are covered by GLOBAL partial unique
     * indexes, so a retained void line still owned its source id and the
     * replacement invoice hit a 23505 on the same hour.
     */
    it("drops the void lines' source pointers so the work can be re-billed", async () => {
      selectRows = [{ status: "partially_paid", clientId: CLIENT_ID }];
      await voidInvoice(INVOICE_ID, "Reissuing against the right engagement.");

      const lineWrite = writesTo(invoiceLineItems)[0];
      expect(lineWrite, "line-item source pointers were never cleared").toBeDefined();
      expect(lineWrite!.sourceTimeEntryId).toBeNull();
      expect(lineWrite!.sourceExpenseId).toBeNull();
    });

    it("still freezes the money: nothing on the invoice row is repriced", async () => {
      selectRows = [{ status: "issued", clientId: CLIENT_ID }];
      await voidInvoice(INVOICE_ID, "Duplicate of AA-1002.");
      const invoiceWrite = writesTo(invoices)[0]!;
      expect(invoiceWrite.status).toBe("void");
      expect(invoiceWrite.totalCents).toBeUndefined();
      expect(invoiceWrite.number).toBeUndefined();
      expect(invoiceWrite.amountPaidCents).toBeUndefined();
    });

    it("refuses to void a draft, which has no number to keep on the record", async () => {
      selectRows = [{ status: "draft", clientId: CLIENT_ID }];
      const result = await voidInvoice(INVOICE_ID, "Started it by mistake.");
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/delete/i);
      expect(updatedValues).toHaveLength(0);
    });
  });

  describe("a send that failed is never recorded as sent", () => {
    const issued = [
      {
        invoice: {
          id: INVOICE_ID,
          status: "issued",
          clientId: CLIENT_ID,
          number: "AA-1001",
          publicToken: "x".repeat(43),
          billToEmail: "billing@example.com",
          title: "Grove Avenue rebuild",
          issueDate: "2026-08-04",
          dueDate: "2026-09-03",
          totalCents: 2409527,
          amountPaidCents: 0,
          billToContactName: "Marie Curie",
          fromName: "Acme Construction",
          fromEmail: "alex@example.com",
          fromPhone: "(555) 010-0100",
        },
        client: { contactName: "Marie Curie", email: "billing@example.com" },
      },
    ];

    /**
     * Regression: sent_at / sent_to_email were written unconditionally, so a
     * Resend 500 (or a missing RESEND_API_KEY) left the invoice reading
     * "Sent Aug 4, 2026 to billing@example.com" forever. The only signal was a
     * toast that vanished on the next refresh, and nobody ever chased it.
     */
    it("writes no sentAt when the mailer reports it did not go out", async () => {
      selectRows = issued;
      sendInvoiceEmail.mockResolvedValueOnce(false);

      const result = await emailInvoice(INVOICE_ID);
      expect(result.ok).toBe(false);
      expect(sendInvoiceEmail).toHaveBeenCalledTimes(1);
      expect(updatedValues).toHaveLength(0);
    });

    it("writes sentAt only when the mailer confirms delivery", async () => {
      selectRows = issued;
      sendInvoiceEmail.mockResolvedValueOnce(true);

      const result = await emailInvoice(INVOICE_ID);
      expect(result.ok).toBe(true);
      const row = writesTo(invoices)[0]!;
      expect(row.sentAt).toBeInstanceOf(Date);
      expect(row.sentToEmail).toBe("billing@example.com");
    });
  });

  describe("duplicating", () => {
    it("copies the header into a fresh draft and nothing else", async () => {
      selectRows = [
        {
          id: INVOICE_ID,
          clientId: CLIENT_ID,
          title: "Grove Avenue rebuild",
          termsNetDays: 45,
          markupBps: 1200,
          notes: "Thanks.",
          internalNotes: "Chase in a week.",
          paymentInstructions: "Cheque, please.",
          payToName: "Acme Construction",
          payUrl: null,
          number: "AA-1001",
          numberSeq: 1001,
          publicToken: "x".repeat(43),
          status: "paid",
          totalCents: 2409527,
          amountPaidCents: 2409527,
        },
      ];

      const result = await duplicateInvoice(INVOICE_ID);
      expect(result.ok).toBe(true);

      const row = insertedValues[0]!;
      expect(row.title).toBe("Grove Avenue rebuild (copy)");
      expect(row.termsNetDays).toBe(45);
      expect(row.markupBps).toBe(1200);
      // None of the things that make a document a document come along.
      expect(row.number).toBeUndefined();
      expect(row.numberSeq).toBeUndefined();
      expect(row.publicToken).toBeUndefined();
      expect(row.status).toBeUndefined();
      expect(row.totalCents).toBeUndefined();
      expect(row.amountPaidCents).toBeUndefined();
    });
  });
});
