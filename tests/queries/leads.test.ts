import { describe, expect, it } from "vitest";

import { isLeadKind, isLeadStatus } from "@/lib/queries/leads";

describe("isLeadStatus type guard", () => {
  it("accepts every valid status", () => {
    for (const s of ["new", "contacted", "quoted", "won", "lost"]) {
      expect(isLeadStatus(s)).toBe(true);
    }
  });

  it("rejects unknown strings", () => {
    expect(isLeadStatus("active")).toBe(false);
    expect(isLeadStatus("NEW")).toBe(false);
    expect(isLeadStatus("")).toBe(false);
  });

  it("rejects undefined", () => {
    expect(isLeadStatus(undefined)).toBe(false);
  });
});

describe("isLeadKind type guard", () => {
  it("accepts every valid business line", () => {
    expect(isLeadKind("remodel")).toBe(true);
    expect(isLeadKind("consulting")).toBe(true);
  });

  it("rejects unknown strings, casing and empties", () => {
    expect(isLeadKind("Consulting")).toBe(false);
    expect(isLeadKind("coaching")).toBe(false);
    expect(isLeadKind("")).toBe(false);
    expect(isLeadKind(undefined)).toBe(false);
  });
});
