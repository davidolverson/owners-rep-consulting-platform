"use client";

import * as React from "react";

import type {
  NetworkCtaType,
  NetworkKey,
  NetworkPlacement,
} from "@/lib/network";

/**
 * Outbound link to a connected destination, with the click counted.
 *
 * WHY THIS FILE OWNS ITS OWN ADAPTER
 *
 * The analytics provider is loaded by <Analytics /> as a plain script tag, so
 * at module-eval time there is nothing to import: `window.plausible` either
 * exists by the time a human clicks or it never will. Importing a provider
 * module here would give this component a hard dependency on analytics being
 * configured, and a destination link that fails to render because a tracking
 * env var is unset is a revenue door closed by a metrics feature.
 */

declare global {
  interface Window {
    /**
     * Injected by the Plausible script tag when NEXT_PUBLIC_PLAUSIBLE_DOMAIN
     * is set. Optional because the site ships and works with analytics off.
     */
    plausible?: (
      event: string,
      opts?: { props?: Record<string, string> },
    ) => void;
  }
}

export type NetworkAnalyticsEvent =
  | "network_section_view"
  | "network_destination_click"
  | "network_inquiry_start"
  | "network_inquiry_submit";

/**
 * The only properties any network event may carry.
 *
 * All three are fixed code-side enums, never CMS text. An event property
 * sourced from an editable field ships somebody's typed sentence into a third
 * party's dashboard, and it makes the property's cardinality unbounded, so the
 * dashboard stops being able to group anything.
 */
export type NetworkEventProps = {
  destination_key: NetworkKey;
  placement: NetworkPlacement;
  cta_type: NetworkCtaType;
};

/**
 * Fire-and-forget. Silent typed no-op when analytics is not loaded.
 *
 * Never throws: this runs inside a click handler on an outbound link, and a
 * handler that throws is a navigation the visitor has to click twice. Never
 * logs, and never sends anything but the three enums above.
 */
export function trackNetworkEvent(
  event: NetworkAnalyticsEvent,
  props: NetworkEventProps,
): void {
  if (typeof window === "undefined") return;

  const send = window.plausible;
  if (typeof send !== "function") return;

  try {
    send(event, {
      props: {
        destination_key: props.destination_key,
        placement: props.placement,
        cta_type: props.cta_type,
      },
    });
  } catch {
    // A broken or blocked analytics shim must not become a broken link.
  }
}

export type TrackedExternalLinkProps = {
  href: string;
  destinationKey: NetworkKey;
  placement: NetworkPlacement;
  ctaType: NetworkCtaType;
  className?: string;
  children: React.ReactNode;
};

export function TrackedExternalLink({
  href,
  destinationKey,
  placement,
  ctaType,
  className,
  children,
}: TrackedExternalLinkProps): React.JSX.Element {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      // No preventDefault and no await: the browser navigates on this click as
      // it normally would. Delaying a real navigation to land a beacon is how
      // an outbound link starts feeling broken on a slow connection.
      onClick={() => {
        trackNetworkEvent("network_destination_click", {
          destination_key: destinationKey,
          placement,
          cta_type: ctaType,
        });
      }}
    >
      {children}
      {/*
        The new-tab warning belongs in the accessible name, not only in a
        tooltip: a screen reader user who is moved to a new tab with no warning
        has lost their back button. The glyph is the sighted half of the same
        message, so it is aria-hidden - announcing "north east arrow" after
        "opens in a new tab" says it twice.
      */}
      <span className="sr-only"> (opens in a new tab)</span>
      <span aria-hidden className="ml-1 leading-none">
        ↗
      </span>
    </a>
  );
}
