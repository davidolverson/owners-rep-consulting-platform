import { describe, expect, it } from "vitest";

import { safeAdminNext } from "@/lib/auth/safe-admin-next";

describe("safeAdminNext", () => {
  it("defaults to /admin", () => {
    expect(safeAdminNext(null)).toBe("/admin");
    expect(safeAdminNext(undefined)).toBe("/admin");
    expect(safeAdminNext("")).toBe("/admin");
  });

  it("allows same-origin admin paths", () => {
    expect(safeAdminNext("/admin")).toBe("/admin");
    expect(safeAdminNext("/admin/leads")).toBe("/admin/leads");
    expect(safeAdminNext("/admin/clients/abc")).toBe("/admin/clients/abc");
  });

  it("rejects open redirects", () => {
    expect(safeAdminNext("https://evil.example")).toBe("/admin");
    expect(safeAdminNext("//evil.example")).toBe("/admin");
    expect(safeAdminNext("/\\evil.example")).toBe("/admin");
    expect(safeAdminNext("javascript:alert(1)")).toBe("/admin");
    expect(safeAdminNext("/login")).toBe("/admin");
    expect(safeAdminNext("/consulting")).toBe("/admin");
  });
});
