"use client";

import { useRouter } from "next/navigation";
import { useTransition, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { leadStatusLabels } from "@/components/leads/lead-status-badge";
import { updateLeadStatus } from "@/lib/actions/update-lead-status";
import type { Lead } from "@/lib/db/schema/leads";

const statuses: Lead["status"][] = [
  "new",
  "contacted",
  "quoted",
  "won",
  "lost",
];

/**
 * The remodel pipeline, and the narrowed vocabularies that borrow it.
 *
 * `options` and `labels` exist so the network line can offer three of these
 * five values under its own words without a second copy of this form - the
 * fork is how a save action, a dirty check and an error region get silently
 * dropped from the copy. See lib/network-lead-status.ts.
 *
 * ⚠️ A stored status outside `options` is still SHOWN as the current value.
 * Filtering it out of the trigger would render the control blank and make an
 * unexpected row look like an unset one.
 */
export function LeadStatusForm({
  lead,
  options = statuses,
  labels = leadStatusLabels,
  label = "Status",
}: {
  lead: Lead;
  options?: Lead["status"][];
  labels?: Record<Lead["status"], string>;
  label?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<Lead["status"]>(lead.status);
  const [error, setError] = useState<string | null>(null);
  const dirty = status !== lead.status;
  const choices = options.includes(lead.status)
    ? options
    : [lead.status, ...options];

  function onSave() {
    setError(null);
    startTransition(async () => {
      const result = await updateLeadStatus({ id: lead.id, status });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium" htmlFor="lead-status-select">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <Select
          value={status}
          onValueChange={(v) => setStatus(v as Lead["status"])}
        >
          <SelectTrigger id="lead-status-select" className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {choices.map((s) => (
              <SelectItem key={s} value={s}>
                {labels[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          size="sm"
          onClick={onSave}
          disabled={!dirty || pending}
        >
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
