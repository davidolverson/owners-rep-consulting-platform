"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelBookingFromOffice,
  setBookingStatus,
} from "@/lib/actions/availability";

/**
 * Per-booking controls in the admin day list.
 *
 * Cancelling is deliberately NOT one of the status buttons. It emails the
 * client, releases the slot and cannot be undone, so it opens a confirm panel
 * with a reason field - the reason goes into the email, and "we had to move
 * this, here is why" is a materially different message from silence.
 */
export function BookingRowActions({
  id,
  status,
}: {
  id: string;
  status: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (status === "cancelled") {
    return <span className="text-xs text-muted-foreground">Cancelled</span>;
  }

  async function mark(next: string) {
    setBusy(true);
    setError(null);
    const result = await setBookingStatus(id, next);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  async function cancel() {
    setBusy(true);
    setError(null);
    const result = await cancelBookingFromOffice(id, reason);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setConfirming(false);
    router.refresh();
  }

  if (confirming) {
    return (
      <div className="w-full space-y-2 rounded-md border border-destructive/40 p-3">
        <p className="text-sm font-medium">Cancel and email the client?</p>
        <Textarea
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
          placeholder="Reason (goes in the email, optional)"
        />
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button type="button" size="sm" onClick={cancel} disabled={busy}>
            {busy ? "Cancelling..." : "Cancel it"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setConfirming(false)}
            disabled={busy}
          >
            Keep it
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {status !== "completed" ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => mark("completed")}
          className="text-xs underline text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          Mark done
        </button>
      ) : null}
      {status !== "no_show" ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => mark("no_show")}
          className="text-xs underline text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          No show
        </button>
      ) : null}
      {status !== "confirmed" ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => mark("confirmed")}
          className="text-xs underline text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          Back to confirmed
        </button>
      ) : null}
      <button
        type="button"
        disabled={busy}
        onClick={() => setConfirming(true)}
        className="text-xs underline text-destructive disabled:opacity-50"
      >
        Cancel
      </button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </div>
  );
}
