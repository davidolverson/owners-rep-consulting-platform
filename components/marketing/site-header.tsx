"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Menu, Phone, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { LogoMark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { contact } from "@/lib/contact";
import { cn } from "@/lib/utils";

/**
 * Primary nav. Drives BOTH the desktop bar and the mobile drawer, so one edit
 * covers both.
 *
 * THE WIDTH BUDGET, measured in Chrome against the built site, not estimated.
 * The container is `max-w-[1440px] px-6`, so the content box is capped at
 * 1392px and NEVER grows past it - a wider monitor buys nothing.
 *
 * ⚠️ THE CAP WAS 1192 UNTIL 2026-08-13, when the container was widened from
 * max-w-[1240px] to match Homepage Asset Pack v2. That bought 200px, and the
 * number above was corrected with the change rather than left to describe the
 * old container - a stale budget is how the bar silently overflowed the last
 * time. Measured widths: logo lockup 195, six nav labels ~440, CTA + theme
 * toggle 222, gaps ~55. That is ~912, so the bar sits ~480px inside the cap.
 *
 * The desktop click-to-call (184) still lives only in the footer, and the
 * EST. 20XX / EST. 2023 stamp (110) is gone from the footer too as of 2026-08-09:
 * nothing establishes 2023 as a start date, so the claim was removed rather
 * than moved. Do not reinstate it here to "win back" the space.
 * Dropping them was already the right trade before
 * this file grew a seventh link: with six links and the click-to-call, the
 * theme toggle sat at x=1578 on a 1440 viewport and `overflow-x: hidden` was
 * quietly eating it. Re-measure before adding either one back.
 */
/*
 * ORDER IS POSITIONING. Consulting leads because the site leads with it: the
 * hourly owner's-representative practice is what the homepage now opens on, and
 * a nav whose first item is "Services" tells a visitor the opposite of what the
 * hero just told them. The build side keeps every page it had - it moved down
 * the bar, it did not leave.
 *
 * The CTA got SHORTER ("Book a Time" vs "Pull a Ticket"), which buys back about
 * 30px.
 */
/*
 * ⚠️ THE COUNT IS SIX, AND THE BUDGET ABOVE NOW DESCRIBES SIX. It used to
 * describe seven, left over from when this array held seven, and a budget that
 * describes an array the file no longer has is how this bar silently overflowed
 * once before: the next person reads the headroom as free and spends it.
 *
 * 2026-08-20: "Partners" became "Network" (/consulting/partners moved out of
 * the bar and into the footer, where it is still linked). That is a SWAP, not
 * an addition - the count did not move off six, and "Network" is one character
 * SHORTER than "Partners", so the measured ~440px of nav labels does not grow.
 * Re-measure before adding a seventh; do not assume the headroom is still
 * there because this change did not consume any.
 *
 * "Inquiry" is here because it was in neither the desktop bar nor the mobile
 * drawer - it existed only in the footer. Every other route to a conversation
 * is "Book a Time", which needs `availability_rules` to have rows in it; with
 * none set the calendar renders zero dates and the written intake form is the
 * ONLY path a visitor has. Leaving the one working funnel out of the navigation
 * is the gap that costs a lead, and it costs it precisely when the calendar is
 * empty.
 */
const links = [
  { href: "/consulting", label: "Consulting" },
  { href: "/consulting/rates", label: "Rates" },
  { href: "/consulting/principles", label: "Principles" },
  { href: "/network", label: "Network" },
  { href: "/consulting/inquiry", label: "Inquiry" },
  { href: "/about", label: "About" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  /**
   * The drawer used to be closable ONLY by the X button. Escape did nothing and
   * a tap outside did nothing, so on a phone the menu sat over the page until
   * you found the same 44px target you opened it with. Measured before the fix:
   * pressing Escape left `aria-expanded="true"` and the nav still mounted.
   *
   * Escape closing a disclosure is the expected keyboard behaviour, and
   * tap-outside is the expected touch behaviour. Focus returns to the toggle on
   * Escape, because sending it to the top of the document instead loses a
   * keyboard user's place.
   */
  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      headerRef.current
        ?.querySelector<HTMLButtonElement>('button[aria-label="Toggle menu"]')
        ?.focus();
    }

    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && headerRef.current?.contains(target)) return;
      setOpen(false);
    }

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  /*
   * No "close on pathname change" effect here on purpose. Every link in the
   * drawer already calls setOpen(false) in its own onClick, so the effect would
   * be a second, redundant path to the same state - and setting state from an
   * effect on a render-derived value is what react-hooks/set-state-in-effect
   * exists to stop.
   */

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 bg-chrome text-chrome-foreground"
    >
      <div className="border-b-[3px] border-brand-red">
        {/* gap-0 from lg up. This dates from when the nav items carried their
            own border-l separators and flex gap was pure decoration: because
            `gap` is a minimum rather than a preference, 16px at each seam was
            32px the content box did not have, and leaving it on pushed the CTA
            and the theme toggle into the right gutter. The nav now spaces
            itself with its own `gap-5 xl:gap-7`, and the box is 1392px rather
            than the 1192px that constraint was measured against. */}
        <div className="mx-auto flex max-w-[1440px] items-stretch justify-between gap-4 lg:gap-0 px-6">
          {/* Logo lockup — actual mark + wordmark */}
          <Link
            href="/"
            className="flex items-center gap-2.5 sm:gap-3 py-3 group shrink-0"
            aria-label="Acme Advisory — home"
          >
            <LogoMark className="h-9 w-9 sm:h-10 sm:w-10 shrink-0" />
            {/*
              BOTH LINES GOLD, and both at the same weight. The lockup was
              white "SOLUTIONS" over grey "CONSTRUCTION" in bold-over-medium,
              which reads as two different things stacked. The comp sets the
              whole wordmark in one gold at one weight and separates the lines
              with letterspacing alone.
            */}
            <span
              aria-hidden
              className="font-display text-[13px] sm:text-sm font-medium uppercase leading-[1.1] tracking-[0.14em] whitespace-nowrap text-brand-red"
            >
              {/*
                The two lines are letterspaced to the SAME width, which is what
                makes a stacked lockup read as one block. "SOLUTIONS" is four
                characters shorter, so it carries the wider tracking; setting
                both to 0.18em left it visibly narrow against the line beneath.
              */}
              <span className="tracking-[0.42em]">SOLUTIONS</span>
              <br />
              <span className="tracking-[0.18em]">CONSTRUCTION</span>
            </span>
            {/* The EST. 20XX / EST. 2023 stamp used to live here. It is gone from
                the bar on purpose - see the width budget above the `links`
                array. It still reads, unabbreviated, in the footer lockup. */}
          </Link>

          {/* Desktop nav.
              Homepage Asset Pack v2 treatment: spaced text links with a short
              gold rule under the current page, not full-height filled cells.

              ⛔ THE GOLD-FILL CONTRAST TRAP IS SIDESTEPPED, NOT FORGOTTEN. The
              old active/hover state painted `bg-brand-red` and therefore had to
              use `text-primary-foreground`, because white on gold is 5.37:1 in
              light mode and 2.05:1 in DARK, which fails AA. This treatment puts
              gold on the dark bar instead of text on gold, so no foreground sits
              on the accent at all. ⚠️ If a filled state ever comes back here it
              needs `text-primary-foreground` again; `tests/contrast.test.ts`
              is what enforces that. */}
          <nav
            className="hidden lg:flex items-center gap-5 xl:gap-7"
            aria-label="Primary"
          >
            {links.map((link) => {
              const active = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "mono-label whitespace-nowrap border-b-2 py-1 transition-colors",
                    active
                      ? "border-brand-red text-brand-red"
                      : "border-transparent hover:text-brand-red",
                  )}
                >
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-stretch gap-0">
            {/* The desktop click-to-call used to live here and it is the
                reason the bar has been overflowing: at 1440 it pushed the
                theme toggle past x=1578 on a 1440 viewport, where
                `overflow-x: hidden` swallowed it silently. The number is one
                tap away in the mobile drawer, and it is in the footer, on
                /about and on every contact surface, so the bar gives the space
                to the six nav labels instead. */}
            {/* Booking CTA. Outlined gold with a calendar mark, matching the
                asset pack. It was a solid gold rectangle; outlining it also
                removes the only remaining place in the bar where a foreground
                colour sits on the accent. */}
            <Link
              href="/consulting/schedule"
              className="hidden sm:inline-flex items-center gap-2 self-center border border-brand-red px-3.5 py-2 xl:px-5 mono-label whitespace-nowrap text-brand-red transition-colors hover:bg-brand-red hover:text-primary-foreground"
              aria-label="Book a Time - pick a consultation slot"
            >
              Book a Time
              <CalendarDays className="h-3.5 w-3.5" aria-hidden />
            </Link>
            <ThemeToggle />
            <button
              type="button"
              className="lg:hidden inline-flex h-11 w-11 items-center justify-center border-l border-current/15"
              aria-label="Toggle menu"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile drawer */}
      {open ? (
        <div className="lg:hidden border-b-[3px] border-brand-red">
          <nav
            className="mx-auto flex max-w-[1440px] flex-col"
            aria-label="Mobile primary"
          >
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 px-6 py-3 mono-label border-t border-current/15"
              >
                {link.label}
              </Link>
            ))}
            <a
              href={`tel:${contact.phoneTel}`}
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 px-6 py-3 mono-label border-t border-current/15"
            >
              <Phone className="h-4 w-4" />
              Call {contact.phoneDisplay}
            </a>
            <Link
              href="/consulting/schedule"
              onClick={() => setOpen(false)}
              className="flex items-center justify-between gap-3 px-6 py-4 mono-label bg-brand-red text-primary-foreground border-t border-current/15"
            >
              <span>Book a Time</span>
              <span aria-hidden>→</span>
            </Link>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
