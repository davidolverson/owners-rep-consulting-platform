/**
 * Single source of truth for the business's public contact details.
 * Used by the header, footer, and consulting pages. Update the number here
 * and it changes everywhere.
 */
const PHONE_DISPLAY = "(555) 010-0100";

export const contact = {
  /** Human-readable, e.g. for display. */
  phoneDisplay: PHONE_DISPLAY,
  /** tel: href target, digits only with country code. */
  phoneTel: `+1${PHONE_DISPLAY.replace(/\D/g, "")}`,
  email: "owner@example.com",
  emailHref: "mailto:owner@example.com",
} as const;
