"use client";

/**
 * TCPA consent for a phone number, as one reusable control.
 *
 * Rules this encodes, so no individual form has to remember them:
 *
 *  - Unticked by default. A pre-ticked box is not consent.
 *  - Never `required`. Consent may not be a condition of service, and the quote
 *    form makes the phone itself mandatory, so gating submit on the tick would
 *    both break the funnel and be the wrong posture. An unticked submission is
 *    accepted and stored call-only.
 *  - Consent attaches to the NUMBER, not the person. If the visitor edits the
 *    phone after ticking, the tick clears itself and the disclosure is shown
 *    again, because the stored record would otherwise name a number nobody
 *    agreed to.
 *  - The whole label is the hit area, so the box is never the target on its own
 *    and the row clears the 44px minimum touch target.
 *
 * The server generates the timestamp and stores the number the tick was given
 * for. A browser clock is not evidence, so nothing here sends one.
 */

import { useEffect, useRef } from "react";

import { currentDisclosure, renderDisclosure } from "@/lib/consent/disclosures";

export interface PhoneConsentProps {
  /** The current value of the phone field this consent belongs to. */
  phone: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /**
   * Who is asking. Named explicitly because the disclosure must identify them.
   * Matches the entity on /terms and in the footer.
   */
  entity?: string;
  id?: string;
  /**
   * Ids of the hint and error text describing this control, space-separated.
   *
   * Reapplied here from the accessibility work on `fix/global-scope-and-a11y`
   * rather than merged from it: that branch's version of this component
   * predates disclosure versioning, so taking its file wholesale would have
   * traded a consent-evidence regression for an accessibility fix. The fix is
   * the two lines; the rest of that file is superseded.
   *
   * Left undefined rather than defaulted to "", because some assistive
   * technology treats an empty `aria-describedby` as a description that exists
   * and is blank, which is worse than none: it reads as handled and stops
   * anyone looking again.
   */
  describedById?: string;
}

export function PhoneConsent({
  phone,
  checked,
  onChange,
  disabled = false,
  entity = "Acme Advisory",
  id = "phoneConsent",
  describedById,
}: PhoneConsentProps) {
  // The number that was on screen when the box was ticked.
  const consentedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!checked) {
      consentedFor.current = null;
      return;
    }
    if (consentedFor.current === null) {
      consentedFor.current = phone.trim();
      return;
    }
    if (phone.trim() !== consentedFor.current) {
      consentedFor.current = null;
      onChange(false);
    }
  }, [phone, checked, onChange]);

  return (
    <label
      htmlFor={id}
      className="flex min-h-11 cursor-pointer items-start gap-3 border border-border bg-background px-4 py-3 text-sm leading-relaxed text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
    >
      <input
        id={id}
        aria-describedby={describedById}
        name="phone_consent"
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        autoComplete="off"
        className="mt-0.5 h-5 w-5 flex-none cursor-pointer accent-brand-red"
      />
      {/*
        The words come from the disclosure register, not from this file.
        47 CFR 64.1200(f)(9)(i) makes consent an agreement to a SPECIFIC
        disclosure, so proving consent means proving what was on screen. While
        this text was a JSX literal, any edit to it silently changed the meaning
        of every consent record already stored, with nothing recording that it
        had happened. Versions are append-only and hash-pinned; the version key
        is written onto the row beside the timestamp.

        To change the wording: add a new entry in lib/consent/disclosures.ts and
        move CURRENT_DISCLOSURE_VERSION. Do not edit this line.
      */}
      <span>{renderDisclosure(currentDisclosure().body, entity)}</span>
    </label>
  );
}
