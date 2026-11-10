import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The TCPA consent record on a client is the point of these tests, for the same
 * reason it is on a lead: a checkbox whose result is not stored is worth
 * nothing, and the parts that make it evidence - a SERVER-generated timestamp,
 * and the exact number the tick was given for - cannot be added retroactively.
 *
 * Mock preamble copied from tests/actions/submit-lead.test.ts, including the
 * top-level `await import` AFTER the vi.mock calls, which is load-bearing.
 */

type Row = Record<string, unknown>;

const insertedValues: Row[] = [];
const updatedValues: Row[] = [];
/**
 * CONSENT-001 appended an immutable consent_events row inside the SAME
 * transaction as the client write, so these actions now open one. The mock
 * grew a `transaction` that hands the same executor to the callback - without
 * it every test here failed with `db.transaction is not a function`, which
 * looks exactly like a broken action and is not.
 *
 * Consent events are captured separately so a test can assert the EVIDENCE was
 * written, not just the columns.
 */
const consentEventValues: Row[] = [];
let selectRows: Row[] = [];
let authed = true;

/** Discriminates the two insert targets without needing real drizzle tables. */
let insertTarget: "clients" | "consent_events" = "clients";

vi.mock("@/lib/db/schema/consent", async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, consentEvents: { __table: "consent_events" } };
});

vi.mock("@/lib/db", () => {
  const exec = {
    insert: (table: unknown) => {
      insertTarget =
        (table as { __table?: string })?.__table === "consent_events"
          ? "consent_events"
          : "clients";
      const target = insertTarget;
      return {
        values: (v: Row) => {
          if (target === "consent_events") consentEventValues.push(v);
          else insertedValues.push(v);
          return {
            returning: async () => [
              { id: "11111111-2222-4333-8444-555555555555" },
            ],
          };
        },
      };
    },
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => selectRows,
        }),
      }),
    }),
    update: () => ({
      set: (v: Row) => ({
        where: async () => {
          updatedValues.push(v);
          return [];
        },
      }),
    }),
  };
  return {
    db: {
      ...exec,
      transaction: async (fn: (tx: typeof exec) => Promise<unknown>) => fn(exec),
    },
  };
});

vi.mock("@/lib/auth/session", () => ({
  requireSession: async () => {
    if (!authed) throw new Error("Unauthorized");
    return { user: { id: "u1", email: "admin@example.com" } };
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { createClient, updateClient, setClientArchived } = await import(
  "@/lib/actions/clients"
);

const valid = {
  displayName: "Riverside Holdings",
  contactName: "Marie Curie",
  companyName: "",
  email: "billing@example.com",
  phone: "(555) 555-0142",
  streetLine1: "100 Example Street",
  city: "Anytown",
  state: "ST",
  postalCode: "00000",
  country: "United States",
  notes: "",
  archived: false,
};

describe("client actions", () => {
  beforeEach(() => {
    insertedValues.length = 0;
    updatedValues.length = 0;
    consentEventValues.length = 0;
    selectRows = [];
    authed = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("the auth gate", () => {
    it("refuses createClient with no session, and writes nothing", async () => {
      authed = false;
      await expect(createClient(valid)).rejects.toThrow("Unauthorized");
      expect(insertedValues).toHaveLength(0);
    });

    it("refuses updateClient with no session", async () => {
      authed = false;
      await expect(
        updateClient("11111111-2222-4333-8444-555555555555", valid),
      ).rejects.toThrow("Unauthorized");
      expect(updatedValues).toHaveLength(0);
    });

    it("refuses setClientArchived with no session", async () => {
      authed = false;
      await expect(
        setClientArchived("11111111-2222-4333-8444-555555555555", true),
      ).rejects.toThrow("Unauthorized");
      expect(updatedValues).toHaveLength(0);
    });
  });

  describe("TCPA consent", () => {
    it("stores consentAt and consentPhone when the box is ticked", async () => {
      const before = Date.now();
      const result = await createClient({ ...valid, phoneConsent: true });
      const after = Date.now();

      expect(result.ok).toBe(true);
      const row = insertedValues[0]!;
      expect(row.consentAt).toBeInstanceOf(Date);
      expect(row.consentPhone).toBe("(555) 555-0142");

      const at = (row.consentAt as Date).getTime();
      expect(at).toBeGreaterThanOrEqual(before);
      expect(at).toBeLessThanOrEqual(after);
    });

    it("ignores a timestamp the caller tries to supply", async () => {
      const forged = new Date("1999-01-01T00:00:00.000Z");
      await createClient({
        ...valid,
        phoneConsent: true,
        consentAt: forged,
        consent_at: forged.toISOString(),
      } as never);

      const row = insertedValues[0]!;
      expect(row.consentAt).toBeInstanceOf(Date);
      expect((row.consentAt as Date).getFullYear()).toBeGreaterThan(2020);
    });

    it("stores nothing when the box is ticked but there is no phone", async () => {
      const result = await createClient({
        ...valid,
        phone: "",
        phoneConsent: true,
      });
      expect(result.ok).toBe(true);
      const row = insertedValues[0]!;
      expect(row.consentAt).toBeNull();
      expect(row.consentPhone).toBeNull();
    });

    it("treats an unticked box as call-only rather than rejecting the client", async () => {
      const result = await createClient(valid);
      expect(result.ok).toBe(true);
      expect(insertedValues[0]!.consentAt).toBeNull();
      expect(insertedValues[0]!.consentPhone).toBeNull();
    });

    it("keeps the ORIGINAL timestamp when nothing about the number changed", async () => {
      // Re-saving an unrelated field must not restate the date the client
      // actually agreed - that date is the evidence.
      const original = new Date("2026-01-15T10:00:00.000Z");
      selectRows = [{ consentAt: original, consentPhone: "(555) 555-0142" }];

      const result = await updateClient(
        "11111111-2222-4333-8444-555555555555",
        { ...valid, phoneConsent: true, companyName: "New Company Name" },
      );

      expect(result.ok).toBe(true);
      expect(updatedValues[0]!.consentAt).toBe(original);
      expect(updatedValues[0]!.consentPhone).toBe("(555) 555-0142");
    });

    it("re-stamps when the number changed, because consent belongs to the NUMBER", async () => {
      const original = new Date("2026-01-15T10:00:00.000Z");
      selectRows = [{ consentAt: original, consentPhone: "(555) 555-0142" }];

      await updateClient("11111111-2222-4333-8444-555555555555", {
        ...valid,
        phone: "(555) 555-0199",
        phoneConsent: true,
      });

      const row = updatedValues[0]!;
      expect(row.consentPhone).toBe("(555) 555-0199");
      expect((row.consentAt as Date).getTime()).toBeGreaterThan(
        original.getTime(),
      );
    });

    it("CONSENT-001: appends immutable evidence, and keeps it when the number changes", async () => {
      // Consent given on creation.
      await createClient({ ...valid, phoneConsent: true });
      expect(consentEventValues).toHaveLength(1);
      expect(consentEventValues[0]).toMatchObject({
        subjectType: "client",
        action: "given",
        phone: "(555) 555-0142",
      });
      expect(consentEventValues[0]!.disclosureVersion).toBeTruthy();

      // Now the number is edited. The COLUMNS clear - that is correct, the new
      // number has no consent - but the evidence for the OLD one must survive.
      consentEventValues.length = 0;
      selectRows = [
        {
          consentAt: new Date("2026-03-01T10:00:00Z"),
          consentPhone: "(555) 555-0142",
          consentDisclosureVersion: "2026-08-11.v1",
        },
      ];
      await updateClient("11111111-2222-4333-8444-555555555555", {
        ...valid,
        phone: "(555) 555-0199",
        phoneConsent: false,
      });

      expect(updatedValues[0]!.consentAt).toBeNull();
      expect(consentEventValues).toHaveLength(1);
      expect(consentEventValues[0]).toMatchObject({
        action: "withdrawn",
        // The withdrawal names the number the consent APPLIED to, which the
        // cleared columns no longer carry. This is the whole finding.
        phone: "(555) 555-0142",
        consentAt: null,
      });
    });

    it("clears the record when the box is unticked on an existing client", async () => {
      selectRows = [
        {
          consentAt: new Date("2026-01-15T10:00:00.000Z"),
          consentPhone: "(555) 555-0142",
        },
      ];

      await updateClient("11111111-2222-4333-8444-555555555555", valid);

      expect(updatedValues[0]!.consentAt).toBeNull();
      expect(updatedValues[0]!.consentPhone).toBeNull();
    });
  });

  describe("validation", () => {
    it("names the field when the billing contact is missing", async () => {
      const result = await createClient({ ...valid, contactName: "" });
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error("expected a failure");
      expect(result.fieldErrors?.contactName?.[0]).toBeTruthy();
      expect(insertedValues).toHaveLength(0);
    });

    it("rejects a bad id before touching the database", async () => {
      const result = await updateClient("not-a-uuid", valid);
      expect(result.ok).toBe(false);
      expect(updatedValues).toHaveLength(0);
    });

    it("turns empty optional text into NULL rather than an empty string", async () => {
      await createClient({ ...valid, companyName: "", notes: "" });
      const row = insertedValues[0]!;
      expect(row.companyName).toBeNull();
      expect(row.notes).toBeNull();
    });
  });
});
