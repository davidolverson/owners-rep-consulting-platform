import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Liveness probe for Coolify. Intentionally does NOT touch the database —
 * a degraded DB shouldn't kill the container loop, that's a separate readiness
 * concern. If you want a readiness probe later, add /api/ready that selects
 * `SELECT 1`.
 */
export function GET() {
  return NextResponse.json({
    ok: true,
    service: "acme-advisory",
    ts: new Date().toISOString(),
  });
}
