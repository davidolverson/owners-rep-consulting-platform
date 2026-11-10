"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { deleteExpense } from "@/lib/actions/expenses";
import { deleteTimeEntry } from "@/lib/actions/time-entries";

/**
 * Remove one unbilled ledger row.
 *
 * Rows that are already on an invoice are not offered a delete at all, and the
 * action refuses one anyway: the invoice holds a snapshot, so deleting the
 * source would change nothing on the document and everything in the ledger.
 */
export function LedgerRowActions({
  kind,
  id,
  billed,
}: {
  kind: "time" | "expense";
  id: string;
  billed: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (billed) return null;

  async function onDelete() {
    const what = kind === "time" ? "time entry" : "expense";
    if (!window.confirm(`Delete this ${what}? This can't be undone.`)) return;
    setBusy(true);
    setError(null);
    const result =
      kind === "time" ? await deleteTimeEntry(id) : await deleteExpense(id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Couldn't delete that.");
      return;
    }
    router.refresh();
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        variant="ghost"
        size="sm"
        onClick={onDelete}
        disabled={busy}
        className="text-brand-red hover:text-brand-red"
      >
        Delete
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-brand-red">
          {error}
        </span>
      ) : null}
    </span>
  );
}
