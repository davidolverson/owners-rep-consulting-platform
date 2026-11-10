/**
 * The consulting lead lifecycle, in one place.
 *
 * The labels are what the operator reads on the screen, and the help text is
 * what stops two people meaning different things by "closed". Both are part of
 * the control, not decoration: REVIEW-NOTE asks that business state be
 * explicit, and a disposition nobody can define is not explicit.
 */

export const consultingLeadStatuses = [
  "new",
  "information_required",
  "accepted",
  "waitlisted",
  "declined",
  "referred",
  "closed",
] as const;

export type ConsultingLeadStatus = (typeof consultingLeadStatuses)[number];

export const consultingLeadStatusLabels: Record<ConsultingLeadStatus, string> = {
  new: "New",
  information_required: "Information required",
  accepted: "Accepted",
  waitlisted: "Waitlisted",
  declined: "Declined",
  referred: "Referred out",
  closed: "Closed",
};

/** One line each, so the meaning is on the screen rather than in someone's head. */
export const consultingLeadStatusHelp: Record<ConsultingLeadStatus, string> = {
  new: "Arrived. Nobody has looked at it yet.",
  information_required: "Waiting on the prospect before this can be decided.",
  accepted: "Taking it on. Becomes a client and an engagement.",
  waitlisted: "Worth doing, but not now. Capacity, not quality.",
  declined: "Deliberately not taking it.",
  referred: "Sent to somebody else, with the prospect's agreement.",
  closed: "Finished or withdrawn. Nothing further.",
};

/**
 * The dispositions that mean a decision has actually been made.
 *
 * `new` and `information_required` are explicitly NOT decisions - they are the
 * two states that still need the operator. The aged-work review in
 * REVIEW-NOTE is built on that distinction.
 */
export const undecidedConsultingStatuses: readonly ConsultingLeadStatus[] = [
  "new",
  "information_required",
];

export function isConsultingLeadStatus(v: unknown): v is ConsultingLeadStatus {
  return (
    typeof v === "string" &&
    (consultingLeadStatuses as readonly string[]).includes(v)
  );
}

export function needsOperatorAttention(
  status: ConsultingLeadStatus | null | undefined,
): boolean {
  return status == null || undecidedConsultingStatuses.includes(status);
}
