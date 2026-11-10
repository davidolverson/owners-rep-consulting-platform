import { describe, expect, it } from "vitest";

import {
  budgetRanges,
  leadInputSchema,
  MAX_PHOTO_B64_LEN,
  MAX_PHOTOS,
  photoInputSchema,
  timelines,
} from "@/lib/validators/lead";

const samplePhoto = {
  filename: "kitchen.jpg",
  contentType: "image/jpeg" as const,
  dataBase64: "aGVsbG8=", // "hello"
};

const valid = {
  fullName: "Jane Doe",
  email: "jane@example.com",
  phone: "(555) 555-0123",
  serviceType: "kitchen_remodel" as const,
  projectLocation: "Anytown",
  projectDetails:
    "Looking to redo the kitchen in our Northside bungalow. Want to open it up to the dining room.",
  estimatedBudget: "25k_100k" as const,
  preferredTimeline: "within_30_days" as const,
};

describe("leadInputSchema", () => {
  it("accepts a fully-filled valid input", () => {
    const result = leadInputSchema.safeParse(valid);
    expect(result.success).toBe(true);
  });

  it("lowercases and trims email", () => {
    const result = leadInputSchema.safeParse({
      ...valid,
      email: "   JANE@Example.COM   ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("jane@example.com");
    }
  });

  it("rejects too-short names", () => {
    const result = leadInputSchema.safeParse({ ...valid, fullName: "J" });
    expect(result.success).toBe(false);
  });

  it("rejects malformed emails", () => {
    const result = leadInputSchema.safeParse({ ...valid, email: "not-an-email" });
    expect(result.success).toBe(false);
  });

  it("rejects phone numbers that don't fit the permissive pattern", () => {
    const result = leadInputSchema.safeParse({ ...valid, phone: "abc" });
    expect(result.success).toBe(false);
  });

  it("accepts US phone formats with separators", () => {
    for (const phone of [
      "(555) 555-0123",
      "555-555-0123",
      "5555550123",
      "+1 555 555 0123",
    ]) {
      const result = leadInputSchema.safeParse({ ...valid, phone });
      expect(result.success, `phone: ${phone}`).toBe(true);
    }
  });

  it("rejects unknown service types", () => {
    const result = leadInputSchema.safeParse({
      ...valid,
      serviceType: "moonshot",
    });
    expect(result.success).toBe(false);
  });

  it("rejects project details that are too short to be useful", () => {
    const result = leadInputSchema.safeParse({
      ...valid,
      projectDetails: "asap",
    });
    expect(result.success).toBe(false);
  });

  it("enforces project details length cap", () => {
    const result = leadInputSchema.safeParse({
      ...valid,
      projectDetails: "x".repeat(4001),
    });
    expect(result.success).toBe(false);
  });

  it("accepts every budget enum value", () => {
    for (const b of budgetRanges) {
      const result = leadInputSchema.safeParse({
        ...valid,
        estimatedBudget: b,
      });
      expect(result.success, `budget: ${b}`).toBe(true);
    }
  });

  it("accepts every timeline enum value", () => {
    for (const t of timelines) {
      const result = leadInputSchema.safeParse({
        ...valid,
        preferredTimeline: t,
      });
      expect(result.success, `timeline: ${t}`).toBe(true);
    }
  });

  it("trims string fields", () => {
    const result = leadInputSchema.safeParse({
      ...valid,
      fullName: "  Jane Doe  ",
      projectLocation: "   Anytown   ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.fullName).toBe("Jane Doe");
      expect(result.data.projectLocation).toBe("Anytown");
    }
  });

  it("accepts input with no photos (optional)", () => {
    const result = leadInputSchema.safeParse(valid);
    expect(result.success).toBe(true);
  });

  it("accepts input with photos up to the limit", () => {
    const photos = Array.from({ length: MAX_PHOTOS }, () => samplePhoto);
    const result = leadInputSchema.safeParse({ ...valid, photos });
    expect(result.success).toBe(true);
  });

  it("rejects more than the photo limit", () => {
    const photos = Array.from({ length: MAX_PHOTOS + 1 }, () => samplePhoto);
    const result = leadInputSchema.safeParse({ ...valid, photos });
    expect(result.success).toBe(false);
  });

  it("accepts a submission with no phoneConsent field — the tick is never required", () => {
    // Consent may not be a condition of service, and the phone on this form is
    // mandatory, so an unticked box must never block the submission.
    const result = leadInputSchema.safeParse(valid);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.phoneConsent).toBeUndefined();
  });

  it("accepts phoneConsent true and false", () => {
    for (const v of [true, false]) {
      const result = leadInputSchema.safeParse({ ...valid, phoneConsent: v });
      expect(result.success, `phoneConsent: ${v}`).toBe(true);
      if (result.success) expect(result.data.phoneConsent).toBe(v);
    }
  });

  it("rejects a non-boolean phoneConsent rather than coercing it truthy", () => {
    const result = leadInputSchema.safeParse({ ...valid, phoneConsent: "yes" });
    expect(result.success).toBe(false);
  });

  it("accepts an optional source attribution string", () => {
    const result = leadInputSchema.safeParse({ ...valid, source: "ref:realtor" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.source).toBe("ref:realtor");
  });

  it("rejects a source string over the length cap", () => {
    const result = leadInputSchema.safeParse({
      ...valid,
      source: "x".repeat(161),
    });
    expect(result.success).toBe(false);
  });
});

describe("photoInputSchema", () => {
  it("accepts a well-formed photo", () => {
    expect(photoInputSchema.safeParse(samplePhoto).success).toBe(true);
  });

  it("rejects disallowed content types", () => {
    const result = photoInputSchema.safeParse({
      ...samplePhoto,
      contentType: "image/gif",
    });
    expect(result.success).toBe(false);
  });

  it("rejects an empty filename", () => {
    const result = photoInputSchema.safeParse({ ...samplePhoto, filename: "" });
    expect(result.success).toBe(false);
  });

  it("rejects base64 over the size ceiling", () => {
    const result = photoInputSchema.safeParse({
      ...samplePhoto,
      dataBase64: "A".repeat(MAX_PHOTO_B64_LEN + 1),
    });
    expect(result.success).toBe(false);
  });
});
