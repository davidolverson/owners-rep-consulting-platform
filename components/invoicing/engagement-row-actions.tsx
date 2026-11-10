"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { setEngagementStatus } from "@/lib/actions/engagements";
import type { EngagementStatus } from "@/lib/validators/engagement";

/**
 * No delete: time entries reference the engagement with ON DELETE RESTRICT, so
 * a delete is a loud database error by design. Archiving is the affordance.
 */
export function EngagementRowActions({
  clientId,
  id,
  status,
}: {
  clientId: string;
  id: string;
  status: EngagementStatus;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function setStatus(next: EngagementStatus) {
    setBusy(true);
    setError(null);
    const result = await setEngagementStatus(id, next);
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "That status change was refused.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href={`/admin/clients/${clientId}/engagements/${id}`}>Open</Link>
        </Button>
        {status === "archived" ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setStatus("active")}
            disabled={busy}
          >
            Reactivate
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setStatus("archived")}
            disabled={busy}
          >
            Archive
          </Button>
        )}
      </div>
      {error ? (
        <p role="alert" className="max-w-xs text-right text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
