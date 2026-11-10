import { describe, expect, it } from "vitest";

import {
  isWellFormedToken,
  mintPublicToken,
  publicInvoiceUrl,
  PUBLIC_TOKEN_BYTES,
  PUBLIC_TOKEN_LENGTH,
  TOKEN_PATTERN,
  tokensMatch,
} from "@/lib/invoicing/token";

describe("mintPublicToken", () => {
  it("carries at least 32 bytes of entropy", () => {
    expect(PUBLIC_TOKEN_BYTES).toBeGreaterThanOrEqual(32);
  });

  it("is 43 URL-safe base64 characters with no padding", () => {
    const token = mintPublicToken();
    expect(token).toHaveLength(PUBLIC_TOKEN_LENGTH);
    expect(token).toMatch(TOKEN_PATTERN);
    expect(token).not.toContain("=");
    expect(token).not.toContain("+");
    expect(token).not.toContain("/");
  });

  it("is different every time", () => {
    const tokens = new Set(Array.from({ length: 500 }, () => mintPublicToken()));
    expect(tokens.size).toBe(500);
  });

  it("survives a round trip through a URL path segment unchanged", () => {
    for (let i = 0; i < 50; i++) {
      const token = mintPublicToken();
      expect(encodeURIComponent(token)).toBe(token);
    }
  });
});

describe("isWellFormedToken", () => {
  it("accepts a freshly minted token", () => {
    expect(isWellFormedToken(mintPublicToken())).toBe(true);
  });

  it("rejects the wrong length, so a probe never becomes a database query", () => {
    expect(isWellFormedToken("a".repeat(42))).toBe(false);
    expect(isWellFormedToken("a".repeat(44))).toBe(false);
    expect(isWellFormedToken("")).toBe(false);
  });

  it("rejects characters outside base64url, including SQL and path metacharacters", () => {
    const base = "a".repeat(42);
    for (const ch of ["+", "/", "=", "'", " ", ".", "%", "\\", "\n"]) {
      expect(isWellFormedToken(base + ch), JSON.stringify(ch)).toBe(false);
    }
  });

  it("rejects non-strings without throwing", () => {
    for (const bad of [undefined, null, 12345, {}, []]) {
      expect(isWellFormedToken(bad)).toBe(false);
    }
  });
});

describe("tokensMatch", () => {
  it("is true for identical tokens", () => {
    const token = mintPublicToken();
    expect(tokensMatch(token, token)).toBe(true);
  });

  it("is false for different tokens of the same length", () => {
    expect(tokensMatch(mintPublicToken(), mintPublicToken())).toBe(false);
  });

  it("returns false rather than THROWING on a length mismatch", () => {
    // crypto.timingSafeEqual throws on unequal-length buffers; a 500 on the
    // public invoice page would itself be an oracle.
    expect(tokensMatch("short", mintPublicToken())).toBe(false);
    expect(tokensMatch(mintPublicToken(), "")).toBe(false);
  });

  it("is false when a single character differs", () => {
    const token = mintPublicToken();
    const flipped = (token[0] === "A" ? "B" : "A") + token.slice(1);
    expect(tokensMatch(token, flipped)).toBe(false);
  });
});

describe("publicInvoiceUrl", () => {
  it("builds a link OUTSIDE /admin", () => {
    const url = publicInvoiceUrl("abc", "https://example.com");
    expect(url).toBe("https://example.com/i/abc");
    // Anything under /admin would be redirected to the login screen by the
    // root proxy matcher, which 302s every real recipient.
    expect(url).not.toContain("/admin");
  });

  it("does not double the slash when the base has a trailing one", () => {
    expect(publicInvoiceUrl("abc", "https://example.com/")).toBe(
      "https://example.com/i/abc",
    );
  });
});
