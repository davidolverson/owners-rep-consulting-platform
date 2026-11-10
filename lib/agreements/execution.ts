/**
 * May this agreement be executed, and on what exact terms?
 *
 * One gate, like lib/consent/eligibility.ts, and for the same reason: the value
 * of a chokepoint is entirely in there being no way around it.
 *
 * THE GATE THAT MATTERS TODAY is the contracting party. `U3` is unresolved -
 * no business-registry (assumed-name) filing has been evidenced (REVIEW-NOTE)
 * - so no template is executable, and every call below refuses. That refusal is
 * a runtime block rather than a note in a document, because a note in a
 * document is what gets missed at the moment somebody wants to sign.
 *
 * An agreement naming a party that does not demonstrably exist is not merely
 * untidy. It is a contract whose counterparty is unevidenced, and this project
 * has already removed one unsupported corporate-form claim from production.
 */

import {
  CONTRACTING_PARTY_PLACEHOLDER,
  getTemplate,
  hashAgreement,
  renderAgreement,
  unresolvedTokens,
  type AgreementVariables,
} from "./templates";

/** The engagement's own snapshot. Never a global constant - see templates.ts. */
export type EngagementTerms = {
  hourlyRateCents: number;
  expenseMarkupBps: number;
  defaultTermsNetDays: number;
};

export type ExecutionRequest = {
  templateVersion: string;
  /**
   * The evidenced contracting party, or null while `U3` is open. Null is the
   * honest value: not an empty string, and never the placeholder passed off as
   * a name.
   */
  contractingParty: string | null;
  clientLegalName: string;
  projectAddress: string;
  effectiveDate: string;
  terms: EngagementTerms;
  signatoryName: string;
  signatureMethod: string;
};

export type ExecutionDecision =
  | {
      executable: true;
      /** Exactly what will be stored on the row. Nothing is recomputed later. */
      snapshot: {
        templateVersion: string;
        executedBodySnapshot: string;
        executedBodySha256: string;
        hourlyRateCentsSnapshot: number;
        expenseMarkupBpsSnapshot: number;
        termsNetDaysSnapshot: number;
      };
    }
  | {
      executable: false;
      reason:
        | "contracting_party_unevidenced"
        | "template_not_executable"
        | "template_unknown"
        | "unresolved_tokens"
        | "placeholder_in_body"
        | "missing_signature_evidence"
        | "terms_invalid";
      explanation: string;
    };

export function formatRate(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** Basis points to a human percentage. 0 -> "0%", 1200 -> "12%", 1250 -> "12.5%". */
export function formatMarkup(bps: number): string {
  if (bps === 0) return "0%";
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/0$/, "")}%`;
}

export function canExecute(req: ExecutionRequest): ExecutionDecision {
  const template = getTemplate(req.templateVersion);
  if (!template) {
    return {
      executable: false,
      reason: "template_unknown",
      explanation:
        `Template "${req.templateVersion}" is not in the register, so the text ` +
        "that would be executed cannot be produced.",
    };
  }

  /**
   * CHECKED FIRST, BEFORE ANYTHING ELSE.
   *
   * Deny-first ordering again: if the cheap validations ran first, a future
   * edit that returned early from one of them would skip this. The failure mode
   * of any change to this function must be "refused to execute", never "executed
   * with a placeholder party".
   */
  if (!template.contractingPartyResolved) {
    return {
      executable: false,
      reason: "template_not_executable",
      explanation:
        `Template "${template.version}" is marked non-executable because the ` +
        "contracting party is unresolved (U3: no business-registry (assumed-name) filing has " +
        "been evidenced). Add an executable template version once the " +
        "Fictitious Name receipt exists - do not flip this flag on a draft.",
    };
  }

  if (!req.contractingParty || !req.contractingParty.trim()) {
    return {
      executable: false,
      reason: "contracting_party_unevidenced",
      explanation:
        "No evidenced contracting party. An agreement needs a party that can " +
        "be shown to exist; see REVIEW-NOTE for the exact " +
        "artifact required.",
    };
  }

  if (req.contractingParty.includes(CONTRACTING_PARTY_PLACEHOLDER)) {
    return {
      executable: false,
      reason: "placeholder_in_body",
      explanation:
        "The placeholder was passed as the contracting party. It exists to be " +
        "impossible to mistake for a name, not to be forwarded as one.",
    };
  }

  if (!req.signatoryName.trim() || !req.signatureMethod.trim()) {
    return {
      executable: false,
      reason: "missing_signature_evidence",
      explanation:
        "Execution requires a signatory name and a description of how the " +
        "signature was captured. Enforceability presumes you can show who " +
        "signed and how.",
    };
  }

  const { hourlyRateCents, expenseMarkupBps, defaultTermsNetDays } = req.terms;
  if (
    !Number.isInteger(hourlyRateCents) ||
    hourlyRateCents < 0 ||
    !Number.isInteger(expenseMarkupBps) ||
    expenseMarkupBps < 0 ||
    expenseMarkupBps > 10000 ||
    !Number.isInteger(defaultTermsNetDays) ||
    defaultTermsNetDays < 0
  ) {
    return {
      executable: false,
      reason: "terms_invalid",
      explanation:
        "The engagement's commercial terms are not a valid snapshot. Money is " +
        "integer cents and markup is integer basis points between 0 and 10000.",
    };
  }

  const vars: AgreementVariables = {
    contractingParty: req.contractingParty,
    clientLegalName: req.clientLegalName,
    projectAddress: req.projectAddress,
    effectiveDate: req.effectiveDate,
    // FROM THE ENGAGEMENT, never from a constant. This is the line that keeps a
    // published-rate change from restating documents clients already hold.
    hourlyRateDisplay: formatRate(hourlyRateCents),
    expenseMarkupDisplay: formatMarkup(expenseMarkupBps),
    termsNetDays: String(defaultTermsNetDays),
  };

  const body = renderAgreement(template.body, vars);

  /**
   * An unfilled `{token}` in an executed legal instrument is a defect, not a
   * cosmetic issue - it is a term nobody agreed to because nobody could read
   * it. Checked on the RENDERED text rather than trusting the variable list,
   * since a template can add a token the type never learned about.
   */
  const leftover = unresolvedTokens(body);
  if (leftover.length) {
    return {
      executable: false,
      reason: "unresolved_tokens",
      explanation: `The rendered agreement still contains ${leftover.join(", ")}.`,
    };
  }

  if (body.includes(CONTRACTING_PARTY_PLACEHOLDER)) {
    return {
      executable: false,
      reason: "placeholder_in_body",
      explanation:
        "The rendered agreement still contains the pending-party placeholder.",
    };
  }

  return {
    executable: true,
    snapshot: {
      templateVersion: template.version,
      executedBodySnapshot: body,
      executedBodySha256: hashAgreement(body),
      hourlyRateCentsSnapshot: hourlyRateCents,
      expenseMarkupBpsSnapshot: expenseMarkupBps,
      termsNetDaysSnapshot: defaultTermsNetDays,
    },
  };
}

/**
 * Does a stored agreement still match the text it says it holds?
 *
 * The trigger prevents mutation through the application; this detects mutation
 * that happened some other way - a restore from a doctored backup, a direct
 * UPDATE run as superuser, a corrupted column. A guarantee nobody can check is
 * a guarantee nobody should rely on.
 */
export function verifyStoredAgreement(row: {
  executedBodySnapshot: string | null;
  executedBodySha256: string | null;
}): { intact: boolean; reason?: string } {
  if (row.executedBodySnapshot === null && row.executedBodySha256 === null) {
    return { intact: true, reason: "draft - nothing executed to verify" };
  }
  if (!row.executedBodySnapshot || !row.executedBodySha256) {
    return { intact: false, reason: "one half of the executed text is missing" };
  }
  const actual = hashAgreement(row.executedBodySnapshot);
  return actual === row.executedBodySha256
    ? { intact: true }
    : {
        intact: false,
        reason: `stored text hashes to ${actual}, row claims ${row.executedBodySha256}`,
      };
}
