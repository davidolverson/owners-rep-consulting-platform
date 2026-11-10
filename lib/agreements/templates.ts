/**
 * The engagement-agreement template register.
 *
 * Same shape as lib/consent/disclosures.ts, for the same reason: an executed
 * agreement is evidence of what was agreed, and evidence whose text can change
 * after the fact is not evidence. the state e-signature statute (UETA) generally provides that an
 * electronically signed agreement is enforceable - a record or
 * signature "may not be denied legal effect or enforceability solely because it
 * is in electronic form". So the legal question is not whether e-signature
 * works. It is whether, two years later, you can show WHAT was signed, BY WHOM,
 * and WHEN. That is an architecture problem, and this is the architecture.
 *
 * TEMPLATES ARE APPEND-ONLY AND HASH-PINNED. Editing a `body` fails CI. To
 * change a clause, add a version.
 *
 * NOTHING HERE IS EXECUTABLE YET, AND THAT IS DELIBERATE.
 * The contracting party is unresolved (`U3`: no business-registry (assumed-name) filing has
 * been evidenced - see REVIEW-NOTE). Every template below
 * carries `contractingPartyResolved: false` and renders the literal placeholder
 * `[CONTRACTING PARTY PENDING REGISTRATION EVIDENCE]`. `canExecute()` in ./execution.ts
 * refuses to execute any agreement built on such a template, so the block is a
 * runtime gate and not a comment somebody can miss.
 *
 * The clauses ARE researched and drafted, because the drafting does not depend
 * on the name. What depends on the name is signing.
 */

import { createHash } from "node:crypto";

/**
 * The literal that stands in for the contracting party. Deliberately impossible
 * to mistake for a real party name - it is not "TBD" or a blank, both of which
 * can survive into a document nobody re-reads.
 */
export const CONTRACTING_PARTY_PLACEHOLDER =
  "[CONTRACTING PARTY PENDING REGISTRATION EVIDENCE]";

export type AgreementTemplate = {
  version: string;
  /** The clause text. Substitutions are the named tokens below and nothing else. */
  body: string;
  sha256: string;
  effectiveFrom: string;
  /**
   * False while the contracting party is a placeholder. `canExecute()` blocks
   * execution on a template with this false; a template is not "nearly ready",
   * it is either executable or it is not.
   */
  contractingPartyResolved: boolean;
  note: string;
};

/**
 * The only substitutions a template body accepts.
 *
 * A closed list on purpose. Free interpolation would let a caller inject
 * arbitrary text into a legal instrument, and "the template said X" would stop
 * being checkable from the template.
 *
 * RATE AND MARKUP ARE NOT IN THIS LIST BY ACCIDENT - see `AgreementVariables`.
 * They are rendered from the ENGAGEMENT's snapshot, never from a constant.
 */
export type AgreementVariables = {
  contractingParty: string;
  clientLegalName: string;
  projectAddress: string;
  effectiveDate: string;
  /**
   * The exact rate snapshotted on the accepted engagement, formatted for
   * display. NOT the published baseline, and never a hardcoded $350:
   * REVIEW-NOTE makes the live published-rate record govern NEW public
   * pricing and NEW-engagement defaults, while "each accepted engagement
   * snapshots its exact rate" and existing engagements retain theirs. An
   * agreement that named a global figure would silently restate every prior
   * engagement's price the day the baseline moved.
   */
  hourlyRateDisplay: string;
  /**
   * Formatted from the engagement's `expenseMarkupBps`, which DEFAULTS TO ZERO.
   * REVIEW-NOTE: markup exists only where the signed engagement explicitly
   * authorises an exact basis-point rate, and no markup revenue may be assumed.
   */
  expenseMarkupDisplay: string;
  termsNetDays: string;
};

export function renderAgreement(
  body: string,
  vars: AgreementVariables,
): string {
  let out = body;
  for (const [key, value] of Object.entries(vars)) {
    out = out.split(`{${key}}`).join(value);
  }
  return out;
}

export function hashAgreement(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

/** Any `{token}` the variables did not fill. An unfilled token in an executed document is a defect. */
export function unresolvedTokens(rendered: string): string[] {
  return [...new Set(rendered.match(/\{[a-zA-Z][a-zA-Z0-9_]*\}/g) ?? [])];
}

const BODY_V1 = `ENGAGEMENT AGREEMENT

1. PARTIES
This agreement is between {contractingParty} ("the Adviser") and
{clientLegalName} ("the Owner"), effective {effectiveDate}.

2. SCOPE
The Adviser provides owner-side advisory services: reviewing bids, proposals,
schedules, change orders, and applications for payment; performing periodic
visual site observations; documenting issues; and making written observations
and recommendations to the Owner.

3. WHAT THE ADVISER IS NOT
The Adviser is not the contractor, the construction manager, or the
superintendent for the project. The Adviser does not direct the trades or
construction means and methods, does not contract for or employ construction
labour, does not obtain permits as the contractor, and does not guarantee any
contractor's performance. Those responsibilities remain with the Owner and the
Owner's properly authorised contractors and design professionals.

This clause states the scope of the engagement. It is not a determination that
any licence is or is not required for it.

4. THE OWNER DECIDES
The Adviser advises; the Owner decides. The Adviser holds no authority to bind
the Owner to any construction contract, to spend money in the Owner's name, or
to make construction decisions on the Owner's behalf. No such authority is
created by this agreement, and none is granted by course of dealing.

5. FEES
The Owner pays the Adviser {hourlyRateDisplay} per hour for time worked. The fee
is hourly and flat. It is never a percentage of the project budget or of any
contract value.

The rate in this agreement is the rate recorded on this engagement when it was
accepted. A later change to the published rate does not alter this agreement,
and this agreement does not alter any other engagement.

6. EXPENSES
Authorised reimbursable expenses are billed at actual cost.

Expense markup on this engagement is {expenseMarkupDisplay}. Markup applies only
where this agreement states an express rate above zero, and any markup is
presented as a separate line on the invoice.

7. INVOICING
Invoices are payable net {termsNetDays} days from the invoice date.

8. NO GUARANTEE
The Adviser gives no guarantee as to project outcome, schedule, budget, or any
contractor's performance. Advice is based on the documents and information the
Owner supplies and on what is visible during periodic observation.

9. NOT LEGAL, TAX, ENGINEERING, OR ARCHITECTURAL ADVICE
The Adviser does not provide legal, tax, engineering, or architectural services.
Engineering and architectural services are separately regulated under state
law. Where those services are required, the Owner
retains an appropriately licensed professional.

10. CONFIDENTIALITY
Each party keeps the other's non-public information confidential, except where
disclosure is required by law or is necessary to perform this agreement.

11. WORK PRODUCT
Reports and written recommendations prepared for the Owner are licensed to the
Owner for this project. The Adviser retains his own templates, methods, and
general knowledge.

12. INDEPENDENT CONTRACTOR
The Adviser is an independent contractor. Nothing here creates an employment
relationship, a partnership, or an agency with authority to bind the Owner.

13. TERMINATION
Either party may terminate on written notice. Fees for time worked and
authorised expenses incurred before termination remain payable.

14. SUSPENSION
The Adviser may suspend work for non-payment, and must suspend any portion of
the work that would require him to perform activity outside the scope in
clauses 2 to 4.

15. GOVERNING LAW
The law of the state in which the project is located governs this agreement.

16. VERSION AND RECORD
The template version this agreement was executed under is recorded with it,
together with the exact text executed, the effective date, and the time of
execution. The executed text does not change after execution. Either party may
request a copy of the executed text as it stood at execution.`;

/**
 * APPEND ONLY. Never edit a `body` or a `sha256`.
 */
export const AGREEMENT_TEMPLATES: readonly AgreementTemplate[] = [
  {
    version: "2026-08-11.draft1",
    body: BODY_V1,
    sha256: "3f7a0523be27fff5762e413aa774a5d0872a79153f2bf643e41c696defcb37e3",
    effectiveFrom: "2026-08-11T00:00:00.000Z",
    contractingPartyResolved: false,
    note:
      "NON-EXECUTABLE DRAFT. Clauses researched under REVIEW-NOTE " +
      "and drafted conservatively; no liability cap and no indemnity, because U5 and U6 " +
      "are unresolved and aggressive boilerplate without support is what this project " +
      "spent a week removing. The contracting party is a placeholder pending registration " +
      "evidence (U3), so canExecute() refuses it.",
  },
] as const;

export const CURRENT_AGREEMENT_TEMPLATE = "2026-08-11.draft1";

const BY_VERSION = new Map(AGREEMENT_TEMPLATES.map((t) => [t.version, t]));

/** Undefined for an unknown version. Never falls back - see disclosures.ts for why. */
export function getTemplate(version: string): AgreementTemplate | undefined {
  return BY_VERSION.get(version);
}

export function currentTemplate(): AgreementTemplate {
  const t = BY_VERSION.get(CURRENT_AGREEMENT_TEMPLATE);
  if (!t) {
    throw new Error(
      `CURRENT_AGREEMENT_TEMPLATE "${CURRENT_AGREEMENT_TEMPLATE}" is not in AGREEMENT_TEMPLATES`,
    );
  }
  return t;
}
