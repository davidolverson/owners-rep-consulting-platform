import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The booking confirmation EMAIL must quote the live rate, not a constant.
 *
 * WHY THIS FILE EXISTS
 * DEGRADED-002 was closed by wiring nine pages to `getPublishedRate()`. This
 * email was wired in the same change and is the surface that matters most, for
 * a reason the pages do not share: a page re-renders on the next request and
 * corrects itself, while an email is a priced promise that sits in a client's
 * inbox forever. It was also the worst offender before the fix, stating the rate
 * TWICE from two different constants that happened to agree.
 *
 * And it had NO test. `tests/` carried notify-lead and email-injection coverage
 * and nothing at all for notify-booking, so the one surface that cannot be
 * corrected after the fact was the one with no guard on its price.
 *
 * THE CONTROL IS THE POINT. Asserting "$425 appears" would also pass if the
 * rate were hard-coded to $425. So each assertion runs TWICE against two
 * different database values, and requires the email to change with them. That
 * is the difference between "the number is right" and "the number is live".
 *
 * lib/db is mocked so this needs no Postgres, mirroring the chains
 * readPublishedRate() uses: select().from().where().limit().
 */

let settingsRows: { hourlyRateCents: number | null }[] = [];

vi.mock("@/lib/db", () => {
  const chain = {
    limit: async () => settingsRows,
    orderBy: () => ({ limit: async () => [] }),
  };
  return { db: { select: () => ({ from: () => ({ where: () => chain }) }) } };
});

const { sendBookingConfirmation } = await import("@/lib/notify-booking");
type BookingPayload = Parameters<typeof sendBookingConfirmation>[0];

const booking: BookingPayload = {
  id: "11111111-2222-3333-4444-555555555555",
  slotDate: "2026-09-15",
  startMinute: 600 as BookingPayload["startMinute"],
  durationMinutes: 60,
  kindLabel: "Consultation",
  fullName: "Marie Curie",
  email: "marie@example.com",
  phone: "(555) 555-0123",
  topic: "Bid leveling on a whole-floor renovation.",
  projectLocation: "Northside Anytown",
  manageToken: "tok_not_a_real_token",
};

describe("the booking confirmation email quotes the live rate", () => {
  const originalEnv = { ...process.env };
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_test_key_not_real";
    process.env.NOTIFY_FROM = "Acme Advisory <leads@example.org>";
    fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email_1" }), { status: 200 }),
    );
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  /** Send one confirmation at `cents` and return the request body Resend got. */
  async function sendAt(cents: number) {
    settingsRows = [{ hourlyRateCents: cents }];
    fetchSpy.mockClear();
    await sendBookingConfirmation(booking);
    const call = fetchSpy.mock.calls.at(-1);
    expect(call, "no request was made to the mail API").toBeDefined();
    return JSON.parse(String((call![1] as RequestInit).body)) as {
      text: string;
      html: string;
      attachments?: { filename: string; content: string }[];
    };
  }

  it("puts the stored rate in the plain-text body, and moves with it", async () => {
    const a = await sendAt(35_000);
    expect(a.text).toContain("$350.00");
    expect(a.text).not.toContain("$425.00");

    const b = await sendAt(42_500);
    expect(b.text).toContain("$425.00");
    expect(
      b.text,
      "the text body still quotes the old rate - it is reading a constant",
    ).not.toContain("$350.00");
  });

  it("puts the stored rate in the HTML body, and moves with it", async () => {
    const a = await sendAt(35_000);
    expect(a.html).toContain("$350.00");

    const b = await sendAt(42_500);
    expect(b.html).toContain("$425.00");
    expect(
      b.html,
      "the HTML body still quotes the old rate - it is reading a constant",
    ).not.toContain("$350.00");
  });

  it("states one rate, not two that happen to agree", async () => {
    /**
     * The pre-fix sentence built itself from RATE_DISPLAY and separately from
     * formatCents(DEFAULT_HOURLY_RATE_CENTS). Two sources that agreed by
     * coincidence is how DEGRADED-002 stayed invisible, so this asserts the
     * email quotes exactly one distinct price.
     */
    const { text } = await sendAt(42_500);
    const prices = [...text.matchAll(/\$\d[\d,]*\.\d{2}/g)].map((m) => m[0]);
    expect(prices.length, "no price in the email at all").toBeGreaterThan(0);
    expect(new Set(prices).size, `email quotes conflicting prices: ${prices.join(", ")}`).toBe(1);
  });

  it("still ships a parseable calendar attachment", async () => {
    // The rate change threaded a new argument through icsAttachment's caller.
    // A broken attachment would not fail any assertion above.
    const { attachments } = await sendAt(35_000);
    expect(attachments?.length, "no .ics attached").toBe(1);
    const ics = Buffer.from(attachments![0]!.content, "base64").toString("utf8");
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("END:VCALENDAR");
    expect(ics).toContain("BEGIN:VEVENT");
    // RFC 5545 line endings. Bare LF is silently refused by Outlook.
    expect(ics.includes("\r\n"), "the .ics is not CRLF-terminated").toBe(true);
  });
});
