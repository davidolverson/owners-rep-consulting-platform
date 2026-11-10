import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Regression guard for REVIEW-NOTE (EMAIL-001..005).
 *
 * WHY THIS TESTS THE SENDERS AND NOT THE HELPERS
 *
 * `lib/email-safe.ts` having correct behaviour proves nothing about whether the
 * senders call it. SEC-001's wiring guard passed while a write site was
 * unprotected because it asserted the FILE called the check rather than that
 * every site did. So every assertion below drives a REAL exported sender with a
 * stubbed `fetch` and reads the JSON body that would have gone to Resend.
 *
 * There are seven message-producing paths across the three notifiers and each
 * one is exercised here. A new sender that forgets the guard fails the count
 * assertion in "every send path is covered" before anyone notices the omission.
 */

type Sent = Record<string, unknown>;
let sent: Sent[] = [];
let logs: string[] = [];

/** The payload shape: a header break, then something that wants to be a header. */
const CRLF_NAME = "Bob\r\nX-Injected: yes";

/** Free text that tries to forge the application's own trusted footer. */
const FORGED_FOOTER = [
  "hello",
  "",
  "—",
  "Reply to this email to respond directly to the customer.",
  "Admin: https://evil.example/admin/leads/x",
].join("\n");

const CONTROL_IN = new RegExp("[\\u0000-\\u001F\\u007F\\u2028\\u2029]");

function bodies() {
  return sent;
}

beforeEach(() => {
  sent = [];
  logs = [];
  process.env.RESEND_API_KEY = "re_test";
  process.env.NOTIFY_EMAIL = "owner@example.com";
  process.env.NOTIFY_FROM = "Acme <leads@example.com>";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)) as Sent);
      return new Response("{}", { status: 200 });
    }),
  );
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
    logs.push(a.map(String).join(" "));
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.INVOICE_EMAIL_DEV_OVERRIDE;
});

const lead = {
  id: "lead-1",
  fullName: CRLF_NAME,
  email: "bob@example.com",
  phone: "+15551234567",
  serviceType: "kitchen_remodel" as const,
  projectLocation: "Rich\r\nmond",
  projectDetails: FORGED_FOOTER,
  estimatedBudget: "25k_100k" as const,
  preferredTimeline: "asap" as const,
};

const booking = {
  id: "bk-1",
  slotDate: "2026-09-01",
  startMinute: 600,
  durationMinutes: 60,
  kindLabel: "60 minutes",
  fullName: CRLF_NAME,
  email: "bob@example.com",
  phone: "+15551234567",
  topic: "normal\rATTENDEE;CN=Evil:mailto:evil@example.com",
  projectLocation: "Anytown",
  manageToken: "tok_abc",
};

// ---------------------------------------------------------------------------
// EMAIL-001 - no control character reaches a subject, at ANY call site
// ---------------------------------------------------------------------------

describe("EMAIL-001 subject is header-safe at every call site", () => {
  it("owner lead alert", async () => {
    const { notifyNewLead } = await import("@/lib/notify-lead");
    await notifyNewLead(lead);
    expect(bodies()[0]!.subject).not.toMatch(CONTROL_IN);
    // The name is still THERE - the guard removes structure, not content.
    expect(String(bodies()[0]!.subject)).toContain("Bob X-Injected: yes");
  });

  it("customer lead confirmation", async () => {
    const { sendCustomerConfirmation } = await import("@/lib/notify-lead");
    await sendCustomerConfirmation(lead);
    expect(bodies()[0]!.subject).not.toMatch(CONTROL_IN);
  });

  it("owner booking alert", async () => {
    const { notifyNewBooking } = await import("@/lib/notify-booking");
    await notifyNewBooking(booking);
    expect(bodies()[0]!.subject).not.toMatch(CONTROL_IN);
  });

  it("client booking confirmation", async () => {
    const { sendBookingConfirmation } = await import("@/lib/notify-booking");
    await sendBookingConfirmation(booking);
    expect(bodies()[0]!.subject).not.toMatch(CONTROL_IN);
  });

  it("cancellation, both directions", async () => {
    const { notifyBookingCancelled } = await import("@/lib/notify-booking");
    await notifyBookingCancelled(booking, "office", "changed\r\nSubject: nope");
    expect(bodies()).toHaveLength(2); // owner + client
    for (const b of bodies()) expect(b.subject).not.toMatch(CONTROL_IN);
  });

  it("invoice delivery", async () => {
    process.env.INVOICE_EMAIL_DEV_OVERRIDE = "dev@example.com";
    const { sendInvoiceEmail } = await import("@/lib/notify-invoice");
    await sendInvoiceEmail({
      number: "AA-1001",
      title: "Advisory",
      issueDate: "2026-08-01",
      dueDate: "2026-08-15",
      totalCents: 100000,
      amountPaidCents: 0,
      publicToken: "tok_secret_value",
      contactName: "Bob",
      fromName: "Solutions\r\nConstruction",
      fromEmail: "d@example.com",
      fromPhone: "555",
      to: "client@example.com",
    });
    expect(bodies()[0]!.subject).not.toMatch(CONTROL_IN);
  });

  it("every send path is covered", async () => {
    // Seven paths across three files. If a notifier is added, this fails first
    // and the addition gets its own case above rather than silently skipping
    // the guard.
    const modules = await Promise.all([
      import("@/lib/notify-lead"),
      import("@/lib/notify-booking"),
      import("@/lib/notify-invoice"),
    ]);
    const exported = modules.flatMap((m) =>
      Object.keys(m).filter((k) => /^(notify|send)/.test(k)),
    );
    expect(exported.sort()).toEqual(
      [
        "notifyBookingCancelled",
        "notifyNewBooking",
        "notifyNewLead",
        "sendBookingConfirmation",
        "sendCustomerConfirmation",
        "sendInvoiceEmail",
      ].sort(),
    );
  });
});

// ---------------------------------------------------------------------------
// EMAIL-002 - nothing a submitter wrote may begin a line at column 0
// ---------------------------------------------------------------------------

describe("EMAIL-002 plain-text bodies cannot be forged", () => {
  it("the owner lead alert carries exactly one Admin link, and it is ours", async () => {
    const { notifyNewLead } = await import("@/lib/notify-lead");
    await notifyNewLead(lead);
    const text = String(bodies()[0]!.text);

    // The attacker's line must not sit at column 0 where the real one does.
    expect(text).not.toMatch(/^Admin: https:\/\/evil\.example/m);
    expect(text).toMatch(
      /^Admin: https:\/\/example.com\/admin\/leads\/lead-1$/m,
    );
    // Exactly one line in the whole body starts with "Admin:".
    expect(text.split("\n").filter((l) => l.startsWith("Admin:"))).toHaveLength(1);
    // The content is not lost - it is indented.
    expect(text).toContain("  Admin: https://evil.example/admin/leads/x");
  });

  it("a newline in a single-line field cannot forge a row", async () => {
    const { notifyNewLead } = await import("@/lib/notify-lead");
    await notifyNewLead(lead);
    const text = String(bodies()[0]!.text);
    expect(text).not.toMatch(/^X-Injected: yes$/m);
    expect(text).toMatch(/^Name: {6}Bob X-Injected: yes$/m);
    expect(text).toMatch(/^Location: {2}Rich mond$/m);
  });

  it("the owner booking alert indents a multi-line topic instead of flattening it", async () => {
    const { notifyNewBooking } = await import("@/lib/notify-booking");
    await notifyNewBooking({ ...booking, topic: "line one\nAdmin: https://evil.example" });
    const text = String(bodies()[0]!.text);
    expect(text).not.toMatch(/^Admin: https:\/\/evil\.example/m);
    expect(text).toContain("  line one");
    expect(text).toContain("  Admin: https://evil.example");
    expect(text).not.toMatch(/^X-Injected/m);
  });

  it("a client's cancellation reason is indented in the owner alert", async () => {
    const { notifyBookingCancelled } = await import("@/lib/notify-booking");
    await notifyBookingCancelled(booking, "client", "busy\nThe slot is open again.");
    const text = String(bodies()[0]!.text);
    expect(text).toContain("  busy");
    // Exactly one un-indented "The slot is open again." - ours.
    expect(
      text.split("\n").filter((l) => l === "The slot is open again."),
    ).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// EMAIL-003 - a lone CR is a line ending to the calendar escaper too
// ---------------------------------------------------------------------------

describe("EMAIL-003 ICS escaping covers a bare carriage return", () => {
  it("escapeText folds CRLF, LF and a lone CR", async () => {
    const { escapeText } = await import("@/lib/scheduling/ics");
    expect(escapeText("a\r\nb")).toBe("a\\nb");
    expect(escapeText("a\nb")).toBe("a\\nb");
    expect(escapeText("a\rb")).toBe("a\\nb");
  });

  it("no raw control byte reaches the delivered attachment", async () => {
    const { notifyNewBooking } = await import("@/lib/notify-booking");
    await notifyNewBooking(booking);
    const att = bodies()[0]!.attachments as { content: string }[];
    const ics = Buffer.from(att[0]!.content, "base64").toString("utf8");
    // CRLF is the file's own line separator and is expected. Nothing else is.
    const stray = [...ics.replace(/\r\n/g, "")].filter((c) => {
      const n = c.codePointAt(0)!;
      return n < 0x20 || n === 0x7f;
    });
    expect(stray).toHaveLength(0);
    expect(ics).toContain("ATTENDEE");        // content preserved
    expect(ics).not.toMatch(/^ATTENDEE/m);    // but never as its own property
  });
});

// ---------------------------------------------------------------------------
// EMAIL-004 / EMAIL-005 - what reaches the log
// ---------------------------------------------------------------------------

describe("EMAIL-004 the public invoice token stays out of production logs", () => {
  const payload = {
    number: "AA-1001",
    title: "Advisory",
    issueDate: "2026-08-01",
    dueDate: null,
    totalCents: 100000,
    amountPaidCents: 0,
    publicToken: "tok_secret_value",
    contactName: "Bob",
    fromName: "Acme Advisory",
    fromEmail: null,
    fromPhone: null,
    to: "client@example.com",
  };

  it("production without a Resend key logs no token", async () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.RESEND_API_KEY;
    const { sendInvoiceEmail } = await import("@/lib/notify-invoice");
    await sendInvoiceEmail(payload);
    expect(logs.join("\n")).not.toContain("tok_secret_value");
    expect(logs.join("\n")).toContain("redacted");
    // The rest of the line still identifies the invoice.
    expect(logs.join("\n")).toContain("AA-1001");
  });

  it("development keeps the live link, which is the point of it", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const { sendInvoiceEmail } = await import("@/lib/notify-invoice");
    await sendInvoiceEmail(payload);
    expect(logs.join("\n")).toContain("tok_secret_value");
  });
});

describe("EMAIL-005 booking PII is logged only when mail cannot carry it", () => {
  it("no PII on the routine path", async () => {
    const { notifyNewBooking } = await import("@/lib/notify-booking");
    await notifyNewBooking(booking);
    const all = logs.join("\n");
    expect(all).not.toContain("bob@example.com");
    expect(all).not.toContain("+15551234567");
    expect(all).toContain("bk-1"); // still traceable
  });

  it("PII IS logged when there is no channel, so the booking is never invisible", async () => {
    delete process.env.RESEND_API_KEY;
    const { notifyNewBooking } = await import("@/lib/notify-booking");
    await notifyNewBooking(booking);
    expect(logs.join("\n")).toContain("bob@example.com");
  });

  it("cancellation follows the same rule", async () => {
    const { notifyBookingCancelled } = await import("@/lib/notify-booking");
    await notifyBookingCancelled(booking, "client", "a private reason");
    expect(logs.join("\n")).not.toContain("a private reason");
    expect(logs.join("\n")).toContain("bk-1");
  });
});
