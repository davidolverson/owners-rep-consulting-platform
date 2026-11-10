"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A horizontally scrolling rail with edge chevrons, matching the featured-work
 * strip in Homepage Asset Pack v2.
 *
 * ⛔ THE CHEVRONS ARE REAL BUTTONS, NOT DECORATION. The mock draws two arrows
 * at the edges of the rail and it would have been a third of the work to render
 * them as inert glyphs. A control that looks pressable and does nothing is worse
 * than no control: it reads as a broken page rather than a static one.
 *
 * They are also HIDDEN when they cannot do anything - at the start, at the end,
 * and whenever the rail is not actually overflowing - so the affordance never
 * lies about what is off-screen. The rail keeps native scrolling and snap
 * points, so touch, trackpad, and keyboard all still work if the buttons never
 * get used.
 *
 * The previous treatment was a line of text reading "Scroll for more Anytown
 * work" with two small arrows. That is honest but it is not the asset pack, and
 * it put the affordance BELOW the content it describes.
 */
export function ScrollRail({
  children,
  label,
}: {
  children: React.ReactNode;
  /** Names the region for assistive tech, e.g. "Featured work". */
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(true);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // 1px of slack: fractional layout widths make an exact comparison flicker.
    setAtStart(el.scrollLeft <= 1);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    measure();
    const el = ref.current;
    if (!el) return;
    // Re-measure on resize too: a rail that overflows at 1024 may not at 1600,
    // and a button that survives that transition points at nothing.
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const nudge = (direction: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.round(el.clientWidth * 0.8), behavior: "smooth" });
  };

  return (
    <div className="relative">
      <div
        ref={ref}
        onScroll={measure}
        role="region"
        aria-label={label}
        tabIndex={0}
        className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>

      <RailButton side="left" hidden={atStart} onClick={() => nudge(-1)} />
      <RailButton side="right" hidden={atEnd} onClick={() => nudge(1)} />
    </div>
  );
}

function RailButton({
  side,
  hidden,
  onClick,
}: {
  side: "left" | "right";
  hidden: boolean;
  onClick: () => void;
}) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      // `hidden` rather than a disabled style: a button that cannot act should
      // leave the layout, not sit there greyed out inviting a click.
      hidden={hidden}
      aria-label={side === "left" ? "Scroll back" : "Scroll forward"}
      className={[
        "absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center",
        "border border-brand-red/60 bg-chrome text-brand-red",
        "transition-colors hover:bg-brand-red hover:text-primary-foreground",
        // ⛔ `sm:flex` not `sm:block`: the icon is centred with flex, and
        // [hidden] loses to a display utility, so the hidden attribute above
        // only works because the visible state is applied by the same property.
        hidden ? "" : "sm:flex",
        side === "left" ? "-left-3 lg:-left-5" : "-right-3 lg:-right-5",
      ].join(" ")}
    >
      <Icon className="h-5 w-5" aria-hidden />
    </button>
  );
}
