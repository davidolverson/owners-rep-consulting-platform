"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateConsultingLeadStatus } from "@/lib/actions/update-lead-status";
import {
  consultingLeadStatusHelp,
  consultingLeadStatusLabels,
  consultingLeadStatuses,
  type ConsultingLeadStatus,
} from "@/lib/consulting-lead-status";
import type { Lead } from "@/lib/db/schema/leads";

/**
 * The disposition control for a consulting lead.
 *
 * Deliberately shows the meaning of the selected disposition underneath it.
 * "Waitlisted" and "declined" are different promises to a person who is
 * waiting to hear from you, and the operator should not have to remember which
 * is which at the moment of deciding.
 */
export function ConsultingStatusForm({ lead }: { lead: Lead }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const current = (lead.consultingStatus ?? "new") as ConsultingLeadStatus;
  const [status, setStatus] = useState<ConsultingLeadStatus>(current);
  const [error, setError] = useState<string | null>(null);
  const dirty = status !== current;

  function onSave() {
    setError(null);
    startTransition(async () => {
      const result = await updateConsultingLeadStatus({
        id: lead.id,
        consultingStatus: status,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium" htmlFor="consulting-status-select">
        Disposition
      </label>
      <div className="flex items-center gap-2">
        <Select
          value={status}
          onValueChange={(v) => setStatus(v as ConsultingLeadStatus)}
        >
          <SelectTrigger
            id="consulting-status-select"
            className="w-56"
            aria-describedby="consulting-status-help"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {consultingLeadStatuses.map((s) => (
              <SelectItem key={s} value={s}>
                {consultingLeadStatusLabels[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button onClick={onSave} disabled={!dirty || pending} size="sm">
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>

      <p id="consulting-status-help" className="text-xs text-muted-foreground">
        {consultingLeadStatusHelp[status]}
      </p>

      {lead.consultingStatusBy && lead.consultingStatusAt ? (
        <p className="text-xs text-muted-foreground">
          Last set by {lead.consultingStatusBy} on{" "}
          {new Intl.DateTimeFormat("en-US", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "America/New_York",
          }).format(lead.consultingStatusAt)}{" "}
          Eastern.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          No disposition recorded yet.
        </p>
      )}

      {error ? (
        <p role="alert" className="text-xs text-brand-red">
          {error}
        </p>
      ) : null}
    </div>
  );
}
