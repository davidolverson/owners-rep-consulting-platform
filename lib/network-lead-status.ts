import type { Lead } from "@/lib/db/schema/leads";

/**
 * THE NETWORK LINE BORROWS THE SHARED STATUS COLUMN, AND NARROWS IT.
 *
 * `lead_status` is a remodel sales funnel: new, contacted, quoted, won, lost.
 * The consulting line refused it outright and got its own enum, because an
 * hourly practice never quotes. A network enquiry is a third shape again - it
 * is a question about somebody else's business - and "quoted" and "won" are
 * not things that happen to one. Offering them would let an operator record a
 * decision that did not occur, on the same screen that records real ones.
 *
 * ⚠️ A FOURTH ENUM WAS NOT ADDED, DELIBERATELY. Three of the five existing
 * values are already true for any enquiry, so this narrows and RELABELS them
 * rather than migrating a new type and a new column:
 *
 *   new       -> New         (arrived, nobody has looked)
 *   contacted -> Contacted   (somebody answered them)
 *   lost      -> Closed      (no further action; NOT a lost sale)
 *
 * Relabelling a stored value per business line is the pattern
 * `consulting_engagement: project_management -> "Owner's advisory"` already
 * set: the KEY is the stored data and must not change, the LABEL is what the
 * line calls it.
 *
 * ▶ If Alex later needs real network dispositions - referred, introduced,
 * declined by the destination - that is a new enum and a migration, the same
 * way consulting got one. This is the honest minimum, not the finished model.
 */
export const NETWORK_LEAD_STATUSES = ["new", "contacted", "lost"] as const;

export type NetworkLeadStatus = (typeof NETWORK_LEAD_STATUSES)[number];

export const networkLeadStatusLabels: Record<NetworkLeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  lost: "Closed",
};

export function isNetworkLeadStatus(
  value: unknown,
): value is NetworkLeadStatus {
  return (
    typeof value === "string" &&
    (NETWORK_LEAD_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * What to call a stored status on a network row.
 *
 * A row can hold `quoted` or `won` even though this line never offers them -
 * an older build, a hand-edited row, or a lead reclassified after the fact.
 * Falling back to the raw remodel label is right: inventing a network word for
 * a value the network line cannot produce would hide that the row is odd.
 */
export function networkStatusLabel(
  status: Lead["status"],
  fallbackLabels: Record<Lead["status"], string>,
): string {
  return isNetworkLeadStatus(status)
    ? networkLeadStatusLabels[status]
    : fallbackLabels[status];
}
