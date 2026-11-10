import { Badge } from "@/components/ui/badge";
import {
  consultingLeadStatusLabels,
  type ConsultingLeadStatus,
} from "@/lib/consulting-lead-status";
import type { Lead } from "@/lib/db/schema/leads";
import { networkStatusLabel } from "@/lib/network-lead-status";

const variantByStatus: Record<
  Lead["status"],
  React.ComponentProps<typeof Badge>["variant"]
> = {
  new: "success",
  contacted: "default",
  quoted: "warning",
  won: "success",
  lost: "muted",
};

const labelByStatus: Record<Lead["status"], string> = {
  new: "New",
  contacted: "Contacted",
  quoted: "Quoted",
  won: "Won",
  lost: "Lost",
};

const consultingVariantByStatus: Record<
  ConsultingLeadStatus,
  React.ComponentProps<typeof Badge>["variant"]
> = {
  new: "success",
  information_required: "warning",
  accepted: "success",
  waitlisted: "default",
  declined: "muted",
  referred: "default",
  closed: "muted",
};

export function LeadStatusBadge({ status }: { status: Lead["status"] }) {
  return (
    <Badge variant={variantByStatus[status]}>{labelByStatus[status]}</Badge>
  );
}

/**
 * The same stored status, in the words the network line uses.
 *
 * See lib/network-lead-status.ts for why `lost` reads as "Closed" here and
 * why a value outside the narrowed set falls back to the remodel label.
 */
export function NetworkLeadStatusBadge({
  status,
}: {
  status: Lead["status"];
}) {
  return (
    <Badge variant={variantByStatus[status]}>
      {networkStatusLabel(status, labelByStatus)}
    </Badge>
  );
}

export function ConsultingLeadStatusBadge({
  status,
}: {
  status: ConsultingLeadStatus | null | undefined;
}) {
  const key = status ?? "new";
  return (
    <Badge variant={consultingVariantByStatus[key]}>
      {consultingLeadStatusLabels[key]}
    </Badge>
  );
}

export { labelByStatus as leadStatusLabels };
