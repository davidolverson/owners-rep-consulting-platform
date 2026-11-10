/**
 * Brand surface: the inline mark, the lockup, and the canonical paths to every
 * raster derivative.
 *
 * The rasters under public/img/brand are neutral placeholders. Replace them
 * with your own logo files (keep the names, or update the constants below with
 * the real intrinsic width/height of your files).
 */
import Image from "next/image";

import { cn } from "@/lib/utils";

/* -------------------------------------------------------------------------
 * Canonical asset paths.
 *
 * These exist so that a header, a footer, an OG card or an email template
 * imports a CONSTANT instead of retyping "/img/brand/brand-nav.png"
 * and getting one character wrong. A mistyped path in Next renders as a broken
 * image with a 404 in the network tab and nothing failing at build time, which
 * is exactly the class of bug that survives review.
 *
 * width/height are the real intrinsic pixel dimensions of the files on disk.
 * next/image requires both, and guessing them is how an image ships with the
 * wrong aspect ratio or triggers a layout shift.
 * ---------------------------------------------------------------------- */

/** Full lockup, transparent, native resolution. The reference derivative. */
export const BRAND_MASTER_LOCKUP = {
  src: "/img/brand/brand-master.png",
  width: 1566,
  height: 953,
  alt: "Acme Advisory",
} as const;

/**
 * Footer lockup. Prefer the WebP and keep the PNG as the fallback sibling -
 * a <picture> can only fall back to a file that exists.
 */
export const BRAND_FOOTER_LOCKUP = {
  src: "/img/brand/brand-lockup-footer.webp",
  fallbackSrc: "/img/brand/brand-lockup-footer.png",
  width: 592,
  height: 360,
  alt: "Acme Advisory",
} as const;

/** Bridge only, no wordmark. For height-constrained headers. */
export const BRAND_NAV_BRIDGE = {
  src: "/img/brand/brand-nav.png",
  width: 427,
  height: 200,
  alt: "Acme Advisory",
} as const;

type LogoProps = {
  className?: string;
  ariaLabel?: string;
  /** When true the mark uses `currentColor` (mono / inverted contexts). */
  mono?: boolean;
};

/**
 * The inline bridge glyph.
 *
 * ⛔ IT IS SQUARE AND MUST STAY SQUARE. Every call site sizes it with a
 * matched pair - `h-9 w-9`, `h-14 w-14`, `h-32 w-32` - across the header, the
 * footer, the about page and the invoice. Widening the viewBox would letterbox
 * the art inside each of those boxes and shrink the mark on four pages at
 * once, and two of those files belong to other people.
 *
 * ⛔ IT IS A SIMPLIFIED GLYPH, NOT THE MASTER ART. The master has 15 cables a
 * side and a photographic gold gradient; neither survives being retyped as
 * path data, and inlining it would put hundreds of KB of SVG into every page.
 * When you want the real art, use BRAND_MASTER_LOCKUP / BRAND_FOOTER_LOCKUP.
 *
 * It is deliberately a touch finer than app/icon.svg: this renders at 36px and
 * up, where one viewBox unit is at least 0.56px, while the favicon renders at
 * 16px where one unit is 0.25px and anything under ~4 units vanishes.
 *
 * Colour comes from `--brand-red` and NOT from `--brand-red-hex`. Both hold the
 * same value in both themes, but the `@media print` block in app/globals.css
 * overrides only `--brand-red` (to #6e4f0c). The old code read
 * `--brand-red-hex`, so a client who printed an invoice while the dark theme
 * was active got the 9.35:1 screen gold laid on white paper at 2.10:1. Reading
 * the token that print actually overrides fixes that without touching
 * invoice-document.tsx.
 */
export function LogoMark({
  className,
  ariaLabel = "Acme Advisory",
  mono = false,
}: LogoProps) {
  const gold = mono ? "currentColor" : "var(--brand-red)";

  return (
    <svg
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={ariaLabel}
      className={cn("inline-block", className)}
    >
      {/* Cable fan, drawn first so the deck and tower overlap the ends
          cleanly instead of leaving notches where the strokes butt in.

          THREE cables a side, not more. The first cut used four a side at
          stroke 2.4; rendered at the header's 36px those eight strokes closed
          up into one solid gold triangle and the mark stopped being a bridge.
          Three leaves ~5px of ground between landings at 36px, which survives
          antialiasing. Checked by rasterising at 36, 40, 56 and 128 - the four
          sizes the call sites actually ask for. */}
      <g stroke={gold} strokeWidth="2.6" strokeLinecap="butt" fill="none">
        <path d="M32 10 L10 43.5" />
        <path d="M32 17 L18 43.5" />
        <path d="M32 24 L26 43.5" />
        <path d="M32 10 L54 43.5" />
        <path d="M32 17 L46 43.5" />
        <path d="M32 24 L38 43.5" />
      </g>
      {/* Deck. It runs 9 units past the outermost cable landing on each side:
          without that overhang the fan and the deck fuse into a plain triangle
          at small sizes and the mark stops reading as a bridge. */}
      <rect x="1" y="43.5" width="62" height="4.5" fill={gold} />
      {/* Tower, carried below the deck the way the master art does. */}
      <rect x="30.2" y="6" width="3.6" height="46.5" fill={gold} />
    </svg>
  );
}

/**
 * Mark plus wordmark, as the real rendered art rather than as live text.
 *
 * ⚠️ THIS COMPONENT STILL HAS NO CALL SITES and it is still not deleted.
 * It previously shipped the RETIRED hexagonal-S treatment, so anyone who
 * reached for "the lockup that already exists" would have imported dead brand
 * and nothing would have failed. Dead code carrying a superseded identity is
 * armed, and the fix is to make it correct, not to remove it. It is now
 * correct, which turns adopting it in the header and footer into a safe
 * refactor instead of a regression.
 *
 * It uses the generated raster, not LogoMark plus styled <span>s. The previous
 * version approximated the wordmark with letter-spaced system type, which is a
 * different typeface from the one in the master art - two lockups that disagree
 * is worse than one lockup used twice.
 */
export function LogoLockup({
  className,
  ariaLabel = "Acme Advisory",
  stacked = false,
}: {
  className?: string;
  ariaLabel?: string;
  /** Kept for API compatibility: controls the rendered height, not the layout. */
  stacked?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center", className)}>
      <Image
        src={BRAND_FOOTER_LOCKUP.src}
        width={BRAND_FOOTER_LOCKUP.width}
        height={BRAND_FOOTER_LOCKUP.height}
        alt={ariaLabel}
        priority={false}
        className={cn(
          "h-auto w-auto",
          stacked ? "max-h-28 sm:max-h-36" : "max-h-14 sm:max-h-16",
        )}
      />
    </span>
  );
}
