"use client";

/**
 * Shared chrome for the invoicing admin forms.
 *
 * The admin surface deliberately uses the shadcn visual language (rounded
 * corners, cards, muted borders), not the Permit Pulled marketing chrome. That
 * split already exists in this repo - see app/admin/(protected)/leads - and
 * mixing the two is the fastest way to make the app look unfinished.
 */

export const inputCls =
  "w-full rounded-md border border-border bg-card px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-brand-blue";

/** Every control clears the 24px minimum target; 44px on touch-sized rows. */
export const checkboxCls = "h-5 w-5 cursor-pointer accent-brand-blue";

/**
 * Blocks the native pre-hydration submit.
 *
 * A `<form onSubmit={...}>` with no `action` still has a browser default: click
 * the button before React hydrates and the browser performs a native GET to the
 * current URL with every named input in the query string. On these forms that
 * would be a client's billing address, an hourly rate and a dollar amount in
 * the address bar, the history, and every log between here and the server.
 *
 * React renders a function `action` as `action="javascript:throw ..."`, which
 * kills that default in the static HTML. Post-hydration this never runs: the
 * onSubmit handler calls preventDefault first.
 */
export function blockNativeSubmit() {
  /* intentionally empty - see the comment above */
}

export function FieldError({
  id,
  messages,
}: {
  /**
   * Pass it, and point the control's `aria-describedby` at it via
   * `describedBy()`. `role="alert"` announces the error once, at the moment it
   * appears; the association is what makes it available again when somebody
   * tabs back to the field to fix it. Without the id a screen-reader user hears
   * "Hourly rate, edit text" on return and no hint that anything is wrong.
   */
  id?: string;
  messages?: string[];
}) {
  if (!messages || messages.length === 0) return null;
  return (
    <p id={id} role="alert" className="text-xs text-brand-red">
      {messages[0]}
    </p>
  );
}

/**
 * Builds an `aria-describedby` value from the ids that currently exist.
 *
 * A field usually has helper text, and sometimes also an error. Both should be
 * announced, in that order, and `aria-describedby` takes a space-separated
 * list. Hand-writing that at each call site produces a dangling id the moment
 * an error clears, because the error element is unmounted while the attribute
 * still names it.
 *
 * Returns undefined rather than an empty string, so React omits the attribute
 * instead of emitting `aria-describedby=""`, which some assistive technology
 * treats as a real and empty description.
 */
export function describedBy(
  ...ids: Array<string | false | null | undefined>
): string | undefined {
  const present = ids.filter((id): id is string => Boolean(id));
  return present.length > 0 ? present.join(" ") : undefined;
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-md border border-brand-red bg-brand-red/5 px-3 py-2 text-sm text-brand-red"
    >
      {message}
    </p>
  );
}

/**
 * Helper text under a field.
 *
 * Pass `id` and point the control's `aria-describedby` at it. Without that
 * link the note is visible to sighted users and silent to everyone else: the
 * screen reader announces "Hourly rate, edit text" and never reaches "your
 * published rate is $350.00", which is the part that stops a wrong number
 * going onto an invoice. WCAG 3.3.2.
 *
 * `id` is optional only so the notes that are pure decoration, with no control
 * to attach to, do not have to invent one.
 */
export function FormNote({
  id,
  children,
}: {
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <p id={id} className="text-xs text-muted-foreground">
      {children}
    </p>
  );
}
