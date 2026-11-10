"use client";

import Link from "next/link";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";

/**
 * Route-level error boundary. Catches anything that throws inside a
 * server or client component in the (marketing) or (admin) trees.
 * Matches the /not-found aesthetic: big display headline, recovery actions.
 *
 * ⚠️ THIS PAGE TOLD PEOPLE TO DO SOMETHING THAT DOES NOT EXIST until
 * 2026-08-12: "head back to the homepage and pull a ticket the normal way".
 * "Pull a ticket" was the REMODEL brand's CTA, removed in the 2026-08-05
 * consulting-only spinoff along with /get-a-quote. It survived here because an
 * error boundary is the one page nobody walks during a redesign - you have to
 * make something throw to see it. /not-found, its sibling, was corrected at the
 * time. Keep the recovery actions pointing at routes this brand actually has.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Send to wherever — currently just stderr. When analytics lands we
    // can pipe this to Plausible custom events.
    console.error("[error boundary]", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-[1440px] flex-col justify-center px-6 py-24">
      <p className="mono-label-xs mb-10 text-brand-red">DISPATCH BLOCKED</p>

      <h1 className="font-display text-[clamp(40px,12vw,160px)] leading-[1.0] sm:leading-[0.85]">
        SOMETHING
        <br />
        <span className="text-brand-red">SNAPPED.</span>
      </h1>

      <p className="mt-6 max-w-md text-muted-foreground">
        We hit a snag rendering this page. The error&apos;s been logged on our
        side. Try again, head back to the homepage, or book a time and we will
        pick it up from there.
      </p>

      {error.digest ? (
        <p className="mt-4 mono-label-xs opacity-60">
          REF // {error.digest.slice(0, 16)}
        </p>
      ) : null}

      <div className="mt-10 flex flex-wrap gap-3">
        <Button onClick={() => reset()} variant="outline">
          Try Again
        </Button>
        <Button asChild variant="primary">
          <Link href="/">Back to Sheet 00</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link href="/consulting/schedule">Book a Time →</Link>
        </Button>
      </div>
    </main>
  );
}
