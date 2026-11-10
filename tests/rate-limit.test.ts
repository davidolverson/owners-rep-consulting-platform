import { describe, expect, it, vi } from "vitest";

import { checkRate } from "@/lib/rate-limit";

describe("checkRate", () => {
  it("allows up to `max` hits within the window", () => {
    const key = `t1:${Math.random()}`;
    expect(checkRate(key, { max: 3, windowMs: 60_000 }).allowed).toBe(true);
    expect(checkRate(key, { max: 3, windowMs: 60_000 }).allowed).toBe(true);
    expect(checkRate(key, { max: 3, windowMs: 60_000 }).allowed).toBe(true);
    expect(checkRate(key, { max: 3, windowMs: 60_000 }).allowed).toBe(false);
  });

  it("returns retryAfterMs when blocked", () => {
    const key = `t2:${Math.random()}`;
    checkRate(key, { max: 1, windowMs: 60_000 });
    const r = checkRate(key, { max: 1, windowMs: 60_000 });
    expect(r.allowed).toBe(false);
    expect(r.retryAfterMs).toBeGreaterThan(0);
    expect(r.retryAfterMs).toBeLessThanOrEqual(60_000);
  });

  it("resets after the window expires", () => {
    const key = `t3:${Math.random()}`;
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      expect(checkRate(key, { max: 1, windowMs: 10_000 }).allowed).toBe(true);
      expect(checkRate(key, { max: 1, windowMs: 10_000 }).allowed).toBe(false);
      vi.setSystemTime(new Date("2026-01-01T00:00:11Z"));
      expect(checkRate(key, { max: 1, windowMs: 10_000 }).allowed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("isolates buckets by key", () => {
    const a = `t4-a:${Math.random()}`;
    const b = `t4-b:${Math.random()}`;
    checkRate(a, { max: 1, windowMs: 60_000 });
    expect(checkRate(a, { max: 1, windowMs: 60_000 }).allowed).toBe(false);
    expect(checkRate(b, { max: 1, windowMs: 60_000 }).allowed).toBe(true);
  });
});
