import { describe, expect, it } from "vitest";

import {
  ABOUT_PORTRAIT_KEY,
  NETWORK_COMMUNITY_KEY,
  allowedMediaKeys,
  isAllowedMediaKey,
} from "@/lib/media";

describe("allowed media keys", () => {
  it("includes the about portrait and partner community network card", () => {
    expect(allowedMediaKeys()).toEqual(
      new Set([ABOUT_PORTRAIT_KEY, NETWORK_COMMUNITY_KEY]),
    );
  });

  it("recognises each allowed key", () => {
    for (const key of allowedMediaKeys()) {
      expect(isAllowedMediaKey(key)).toBe(true);
    }
    expect(isAllowedMediaKey("network:other.webp")).toBe(false);
  });
});
