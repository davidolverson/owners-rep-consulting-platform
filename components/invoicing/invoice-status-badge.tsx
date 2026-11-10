import { Badge } from "@/components/ui/badge";
import type { InvoiceStatus } from "@/lib/invoicing/status";
import { invoiceStatusLabels } from "@/lib/validators/invoice";

/**
 * Mirrors components/leads/lead-status-badge.tsx: a status -> variant record and
 * a status -> label record, re-exported so pages import the labels from one
 * place.
 *
 * `overdue` is not a status - it is derived from the due date every time it is
 * asked - so it renders as its own badge alongside, never instead.
 */
const variantByStatus: Record<
  InvoiceStatus,
  React.ComponentProps<typeof Badge>["variant"]
> = {
  draft: "muted",
  issued: "default",
  partially_paid: "warning",
  paid: "success",
  void: "muted",
};

export function InvoiceStatusBadge({
  status,
  overdue = false,
}: {
  status: InvoiceStatus;
  overdue?: boolean;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge variant={variantByStatus[status]}>
        {invoiceStatusLabels[status]}
      </Badge>
      {overdue ? <Badge variant="destructive">Overdue</Badge> : null}
    </span>
  );
}

export { invoiceStatusLabels };
