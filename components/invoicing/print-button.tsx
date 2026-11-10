"use client";

import { Printer } from "lucide-react";

/**
 * The whole PDF pipeline. No PDF library is permitted on this project, so the
 * document is styled for paper in the `@media print` block of app/globals.css
 * and the browser's own "Save as PDF" does the rendering.
 *
 * A plain <button type="button"> with an onClick: there is no form here, so
 * there is nothing to fall back to a native GET, and nothing to leak into a URL.
 * If JavaScript never runs, Ctrl+P still produces the identical document - the
 * button is a convenience, not the mechanism.
 */
export function PrintButton({ label = "Print / Save as PDF" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="mono-label inline-flex min-h-11 items-center gap-2 border border-border-strong px-4 transition-colors hover:bg-surface-inverted hover:text-foreground-inverted"
    >
      <Printer className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}
