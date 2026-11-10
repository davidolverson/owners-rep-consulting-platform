"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cancelBookingByToken } from "@/lib/actions/bookings";

/**
 * Client-side cancellation from /b/<token>.
 *
 * TWO-STEP ON PURPOSE. A single "Cancel" button one tap from the top of an
 * email link is a mis-tap away from destroying an appointment, and there is no
 * undo - the slot is immediately released to whoever loads the picker next.
 * Opening a confirm panel costs one tap and removes the whole class of mistake.
 *
 * No window.confirm(): a native modal blocks the page, reads as a browser
 * warning rather than a decision, and cannot carry the reason field.
 */
export function CancelBooking({ token }: { token: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    const result = await cancelBookingByToken(token, reason);
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "We couldn't cancel that. Please call us.");
      return;
    }
    router.refresh();
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mono-label-xs text-muted-foreground underline underline-offset-4 transition-colors hover:text-brand-red"
      >
        CANCEL THIS APPOINTMENT
      </button>
    );
  }

  return (
    <div className="space-y-4 border border-brand-red p-5">
      <p className="font-display text-xl">Cancel this appointment?</p>
      <p className="text-sm text-muted-foreground">
        The time goes back on the calendar straight away. If you want a different
        time instead, book the new one first.
      </p>

      <div className="space-y-2">
        <label htmlFor="cancel-reason" className="mono-label-xs text-muted-foreground">
          ANYTHING WE SHOULD KNOW? (OPTIONAL)
        </label>
        <Textarea
          id="cancel-reason"
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
        />
      </div>

      {error ? (
        <p role="alert" className="text-sm text-brand-red">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="primary" onClick={confirm} disabled={busy}>
          {busy ? "Cancelling..." : "Yes, cancel it"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => setOpen(false)}
          disabled={busy}
        >
          Keep it
        </Button>
      </div>
    </div>
  );
}
