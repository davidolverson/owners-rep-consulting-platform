import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  notifyNewLead,
  sendCustomerConfirmation,
  type NewLeadPayload,
} from "@/lib/notify-lead";

const sample: NewLeadPayload = {
  id: "11111111-2222-3333-4444-555555555555",
  fullName: "Marie Curie",
  email: "marie@example.com",
  phone: "(555) 555-0123",
  serviceType: "kitchen_remodel",
  projectLocation: "Northside Anytown",
  projectDetails: "Galley kitchen, want to open it up to the dining room.",
  estimatedBudget: "25k_100k",
  preferredTimeline: "within_30_days",
};

describe("notifyNewLead", () => {
  const originalEnv = { ...process.env };
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.NOTIFY_EMAIL;
    delete process.env.NOTIFY_FROM;
    fetchSpy = vi.spyOn(global, "fetch");
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("logs to console when no email destination is set", async () => {
    await notifyNewLead(sample);
    expect(logSpy).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("logs + warns when NOTIFY_EMAIL is set but RESEND_API_KEY is missing", async () => {
    process.env.NOTIFY_EMAIL = "ops@example.com";
    await notifyNewLead(sample);
    expect(logSpy).toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("POSTs to Resend when both env vars are set", async () => {
    process.env.NOTIFY_EMAIL = "ops@example.com";
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "msg_1" }), { status: 200 }),
    );

    await notifyNewLead(sample);

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init).toMatchObject({ method: "POST" });
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer re_test123");
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.to).toEqual(["ops@example.com"]);
    expect(body.subject).toContain("Marie Curie");
    expect(body.subject).toContain("Kitchen Remodels");
    expect(body.reply_to).toBe("marie@example.com");
    expect(body.html).toContain("Marie Curie");
    expect(body.text).toContain("Galley kitchen");
  });

  it("does not throw on Resend non-2xx", async () => {
    process.env.NOTIFY_EMAIL = "ops@example.com";
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy.mockResolvedValueOnce(
      new Response("forbidden", { status: 403 }),
    );

    await expect(notifyNewLead(sample)).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalled();
  });

  it("does not throw on fetch network error", async () => {
    process.env.NOTIFY_EMAIL = "ops@example.com";
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy.mockRejectedValueOnce(new Error("ECONNRESET"));

    await expect(notifyNewLead(sample)).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalled();
  });

  it("marks the number CALL ONLY when there is no consent record", async () => {
    // Whoever reads this alert is the person about to make the call.
    process.env.NOTIFY_EMAIL = "ops@example.com";
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy.mockResolvedValueOnce(new Response("{}", { status: 200 }));

    await notifyNewLead(sample);

    const body = JSON.parse(
      (fetchSpy.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.text).toContain("CALL ONLY");
    expect(body.html).toContain("CALL ONLY");
  });

  it("marks the number callable and textable when consent matches it", async () => {
    process.env.NOTIFY_EMAIL = "ops@example.com";
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy.mockResolvedValueOnce(new Response("{}", { status: 200 }));

    await notifyNewLead({
      ...sample,
      consentAt: new Date("2026-08-02T15:04:05.000Z"),
      consentPhone: sample.phone,
    });

    const body = JSON.parse(
      (fetchSpy.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.text).toContain("May call & text");
    expect(body.text).not.toContain("CALL ONLY");
    expect(body.html).toContain("May call &amp; text");
  });

  it("falls back to CALL ONLY when the consent names a different number", async () => {
    process.env.NOTIFY_EMAIL = "ops@example.com";
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy.mockResolvedValueOnce(new Response("{}", { status: 200 }));

    await notifyNewLead({
      ...sample,
      phone: "(555) 555-0999",
      consentAt: new Date("2026-08-02T15:04:05.000Z"),
      consentPhone: "(555) 555-0123",
    });

    const body = JSON.parse(
      (fetchSpy.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.text).toContain("CALL ONLY");
  });

  it("escapes HTML in the user-supplied details", async () => {
    process.env.NOTIFY_EMAIL = "ops@example.com";
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy.mockResolvedValueOnce(
      new Response("{}", { status: 200 }),
    );

    await notifyNewLead({
      ...sample,
      projectDetails: "<script>alert('xss')</script>",
    });
    const body = JSON.parse(
      (fetchSpy.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.html).not.toContain("<script>");
    expect(body.html).toContain("&lt;script&gt;");
  });
});

describe("sendCustomerConfirmation", () => {
  const originalEnv = { ...process.env };
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.NOTIFY_EMAIL;
    delete process.env.NOTIFY_FROM;
    fetchSpy = vi.spyOn(global, "fetch");
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("is a no-op log when RESEND_API_KEY is missing", async () => {
    await sendCustomerConfirmation(sample);
    expect(logSpy).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("emails the customer (not the owner) and routes replies to the owner", async () => {
    process.env.RESEND_API_KEY = "re_test123";
    process.env.NOTIFY_EMAIL = "ops@example.com";
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "msg_1" }), { status: 200 }),
    );

    await sendCustomerConfirmation(sample);

    expect(fetchSpy).toHaveBeenCalledOnce();
    const body = JSON.parse(
      (fetchSpy.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.to).toEqual(["marie@example.com"]);
    expect(body.reply_to).toBe("ops@example.com");
    expect(body.subject).toContain("Acme Advisory");
    expect(body.text).toContain("Marie");
    expect(body.html).toContain("Kitchen Remodels");
  });

  it("does not throw on Resend error", async () => {
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy.mockResolvedValueOnce(new Response("nope", { status: 422 }));
    await expect(sendCustomerConfirmation(sample)).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalled();
  });

  it("escapes HTML in user-supplied fields", async () => {
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    await sendCustomerConfirmation({
      ...sample,
      projectLocation: "<script>alert(1)</script>",
    });
    const body = JSON.parse(
      (fetchSpy.mock.calls[0]![1] as RequestInit).body as string,
    );
    expect(body.html).not.toContain("<script>");
    expect(body.html).toContain("&lt;script&gt;");
  });
});

/**
 * Consulting alerts. Alex triages these on a phone: the subject line has to
 * say which business it is before he opens anything, and the qualifying answers
 * have to be in the body, not one click away in the admin.
 */
describe("notifyNewLead — consulting inquiries", () => {
  const originalEnv = { ...process.env };
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  const consulting: NewLeadPayload = {
    ...sample,
    leadKind: "consulting",
    consultingEngagement: "project_management",
    clientRole: "investor",
    projectValueBand: "100k_500k",
    estimatedBudget: "100k_plus",
  };

  function sentBody() {
    return JSON.parse(
      (fetchSpy.mock.calls[0]![1] as RequestInit).body as string,
    ) as { subject: string; text: string; html: string };
  }

  beforeEach(() => {
    delete process.env.NOTIFY_FROM;
    process.env.NOTIFY_EMAIL = "ops@example.com";
    process.env.RESEND_API_KEY = "re_test123";
    fetchSpy = vi.spyOn(global, "fetch");
    fetchSpy.mockResolvedValue(new Response("{}", { status: 200 }));
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("names the business line in the subject", async () => {
    await notifyNewLead(consulting);
    expect(sentBody().subject).toContain("New consulting inquiry");
    // Label changed to "Owner's advisory" on 2026-08-10 with the advisory-scope
    // copy correction. The stored enum key `project_management` is unchanged;
    // only what a human reads moved. Asserting the LABEL is right - it is what
    // reaches the inbox.
    expect(sentBody().subject).toContain("Owner's advisory");
  });

  it("leaves the remodel subject alone", async () => {
    await notifyNewLead(sample);
    const { subject } = sentBody();
    expect(subject).toContain("New lead");
    expect(subject).not.toContain("consulting");
  });

  it("puts the qualifying answers in both renderings", async () => {
    await notifyNewLead(consulting);
    const { text, html } = sentBody();
    for (const value of ["Investor / flipper"]) {
      expect(text).toContain(value);
      expect(html).toContain(value);
    }
    // The engagement label gained an apostrophe on 2026-08-10 ("Project
    // management" -> "Owner's advisory"). The HTML renderer escapes it, which
    // is correct behaviour, so it is matched in its escaped form here - the
    // same treatment the currency range below already gets.
    expect(text).toContain("Owner's advisory");
    expect(html).toContain("Owner&#39;s advisory");
    // "$100K - $500K" is escaped in the HTML, so match the escaped form there.
    expect(text).toContain("$100K - $500K");
    expect(html).toContain("$100K - $500K");
  });

  it("marks the budget as derived so nobody quotes it back as their number", async () => {
    // On a consulting row estimated_budget is mirrored from the value band,
    // not typed by the inquirer. Saying so in the alert is the difference
    // between a note and a misquote.
    await notifyNewLead(consulting);
    expect(sentBody().text).toContain("(from project value)");
  });

  it("omits a skipped answer instead of printing a blank row", async () => {
    await notifyNewLead({
      ...consulting,
      clientRole: null,
      consultingEngagement: null,
    });
    const { subject, text } = sentBody();
    expect(subject).toContain("Engagement TBD");
    expect(text).not.toContain("Needs:");
    expect(text).not.toContain("Who:");
    // The one they did answer is still there.
    expect(text).toContain("$100K - $500K");
  });

  it("prints nothing consulting-shaped on a remodel lead", async () => {
    await notifyNewLead(sample);
    const { text } = sentBody();
    expect(text).not.toContain("Project value");
    expect(text).not.toContain("(from project value)");
  });

  it("treats a legacy NULL leadKind as a remodel lead", async () => {
    await notifyNewLead({ ...sample, leadKind: null });
    expect(sentBody().subject).toContain("New lead");
  });
});
