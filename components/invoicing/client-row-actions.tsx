"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { setClientArchived } from "@/lib/actions/clients";

/**
 * There is no delete. Engagements reference the client with ON DELETE RESTRICT,
 * so a delete would be a database error anyway - and it should be, because one
 * mis-click on a list row must not be able to take a billing history with it.
 * Archiving is the affordance.
 */
export function ClientRowActions({
  id,
  archived,
}: {
  id: string;
  archived: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (
      !archived &&
      !window.confirm(
        "Archive this client? They stay in the records and on every invoice - they just drop out of your day-to-day lists.",
      )
    ) {
      return;
    }
    setBusy(true);
    await setClientArchived(id, !archived);
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild variant="outline" size="sm">
        <Link href={`/admin/clients/${id}/edit`}>Edit</Link>
      </Button>
      <Button variant="ghost" size="sm" onClick={toggle} disabled={busy}>
        {archived ? "Restore" : "Archive"}
      </Button>
    </div>
  );
}
