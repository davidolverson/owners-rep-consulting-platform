"use client";

import { useState } from "react";

import { saveJurisdictionReview } from "@/lib/actions/jurisdiction";
import { Button } from "@/components/ui/button";
import { FieldError, FormNote, describedBy, } from "@/components/invoicing/form-utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { JurisdictionReview } from "@/lib/db/schema/jurisdiction";

/**
 * The jurisdiction gate, as a form.
 *
 * WHAT IT IS FOR
 * Recording a determination somebody made, with their name on it. It does not
 * advise, it does not validate against any jurisdiction's rules, and it must
 * never start doing either. Every field is free text on purpose: a dropdown of
 * countries with rules attached would look like guidance, and it would be
 * wrong somewhere within a year.
 *
 * The conditional determinations are optional because a Anytown remote
 * engagement genuinely has nothing to say about work permits, and a gate that
 * demands nine "n/a"s stops being read. The always-required ones are the
 * questions that have an answer on every engagement, including the boring ones.
 *
 * REVIEW-NOTE; verifiable condition REVIEW-NOTE.
 */

const DISPOSITIONS: { value: string; label: string; hint: string }[] = [
  { value: "pending", label: "Pending", hint: "Not decided yet. The engagement stays non-billable." },
  { value: "proceed", label: "Proceed", hint: "Clear to work as scoped." },
  {
    value: "proceed_with_bounded_scope",
    label: "Proceed with bounded scope",
    hint: "Clear to work, but only within a limitation you write down below.",
  },
  {
    value: "local_review_required",
    label: "Local review required",
    hint: "A local professional or counsel has to look at this first.",
  },
  { value: "refer", label: "Refer out", hint: "Send this to somebody else." },
  { value: "decline", label: "Decline", hint: "Do not take this work." },
];

const DELIVERY_MODES = [
  { value: "remote", label: "Remote" },
  { value: "on_site", label: "On site" },
  { value: "mixed", label: "Mixed" },
];

type Props = { engagementId: string; existing: JurisdictionReview | null };

export function JurisdictionReviewForm({ engagementId, existing }: Props) {
  const [clientCountry, setClientCountry] = useState(existing?.clientCountry ?? "");
  const [clientRegion, setClientRegion] = useState(existing?.clientRegion ?? "");
  const [projectCountry, setProjectCountry] = useState(existing?.projectCountry ?? "");
  const [projectRegion, setProjectRegion] = useState(existing?.projectRegion ?? "");
  const [deliveryMode, setDeliveryMode] = useState<string>(
    existing?.deliveryMode ?? "remote",
  );
  const [offer, setOffer] = useState(existing?.offer ?? "");
  const [activities, setActivities] = useState(existing?.activities ?? "");
  const [regulatedActivities, setRegulatedActivities] = useState(
    existing?.regulatedActivities ?? "",
  );
  const [licensingDetermination, setLicensingDetermination] = useState(
    existing?.licensingDetermination ?? "",
  );
  const [travelAuthorisationDetermination, setTravelAuthorisationDetermination] =
    useState(existing?.travelAuthorisationDetermination ?? "");
  const [privacyConsideration, setPrivacyConsideration] = useState(
    existing?.privacyConsideration ?? "",
  );
  const [sanctionsConsideration, setSanctionsConsideration] = useState(
    existing?.sanctionsConsideration ?? "",
  );
  const [taxConsideration, setTaxConsideration] = useState(
    existing?.taxConsideration ?? "",
  );
  const [disposition, setDisposition] = useState<string>(
    existing?.disposition ?? "pending",
  );
  const [boundedScopeLimitation, setBoundedScopeLimitation] = useState(
    existing?.boundedScopeLimitation ?? "",
  );

  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setFormError(null);
    setSaved(false);
    setFieldErrors({});

    const result = await saveJurisdictionReview({
      engagementId,
      clientCountry,
      clientRegion,
      projectCountry,
      projectRegion,
      deliveryMode,
      offer,
      activities,
      regulatedActivities,
      licensingDetermination,
      travelAuthorisationDetermination,
      privacyConsideration,
      sanctionsConsideration,
      taxConsideration,
      disposition,
      boundedScopeLimitation,
    });

    setPending(false);
    if (result.ok) {
      setSaved(true);
      return;
    }
    setFormError(result.error);
    setFieldErrors(result.fieldErrors ?? {});
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {/* Live region rendered unconditionally so a screen reader sees the empty
          node before it fills. */}
      <p role="status" aria-live="polite" className="sr-only">
        {saved ? "Jurisdiction review saved." : ""}
      </p>

      {formError ? (
        <p role="alert" className="text-sm text-brand-red">
          {formError}
        </p>
      ) : null}
      {saved ? (
        <p className="text-sm text-muted-foreground">
          Saved. {existing ? "Review updated." : "Review recorded."}
        </p>
      ) : null}

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="clientCountry">Client country</Label>
          <Input
            id="clientCountry"
            aria-describedby={describedBy("clientCountry-note", fieldErrors.clientCountry && "clientCountry-error")}
            aria-invalid={fieldErrors.clientCountry ? true : undefined}
            value={clientCountry}
            onChange={(e) => setClientCountry(e.target.value)}
            autoComplete="off"
          />
          <FormNote id="clientCountry-note">Where the client is, not where the project is.</FormNote>
          <FieldError id="clientCountry-error" messages={fieldErrors.clientCountry} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="clientRegion">Client state or province</Label>
          <Input
            id="clientRegion"
            aria-describedby={describedBy("clientRegion-note", fieldErrors.clientRegion && "clientRegion-error")}
            aria-invalid={fieldErrors.clientRegion ? true : undefined}
            value={clientRegion}
            onChange={(e) => setClientRegion(e.target.value)}
            autoComplete="off"
          />
          <FormNote id="clientRegion-note">Leave blank where it does not apply.</FormNote>
          <FieldError id="clientRegion-error" messages={fieldErrors.clientRegion} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="projectCountry">Project country</Label>
          <Input
            id="projectCountry"
            aria-describedby={describedBy("projectCountry-note", fieldErrors.projectCountry && "projectCountry-error")}
            aria-invalid={fieldErrors.projectCountry ? true : undefined}
            value={projectCountry}
            onChange={(e) => setProjectCountry(e.target.value)}
            autoComplete="off"
          />
          <FormNote id="projectCountry-note">
            The law that usually matters most for on-site work.
          </FormNote>
          <FieldError id="projectCountry-error" messages={fieldErrors.projectCountry} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="projectRegion">Project state or province</Label>
          <Input
            id="projectRegion"
            aria-describedby={describedBy("projectRegion-note", fieldErrors.projectRegion && "projectRegion-error")}
            aria-invalid={fieldErrors.projectRegion ? true : undefined}
            value={projectRegion}
            onChange={(e) => setProjectRegion(e.target.value)}
            autoComplete="off"
          />
          <FormNote id="projectRegion-note">Leave blank where it does not apply.</FormNote>
          <FieldError id="projectRegion-error" messages={fieldErrors.projectRegion} />
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Delivery</legend>
        <div className="flex flex-wrap gap-4">
          {DELIVERY_MODES.map((mode) => (
            <label key={mode.value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="deliveryMode"
                value={mode.value}
                checked={deliveryMode === mode.value}
                onChange={() => setDeliveryMode(mode.value)}
                className="h-4 w-4 accent-brand-red"
              />
              {mode.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor="offer">Intended Offer</Label>
        <Input
          id="offer"
          aria-describedby={describedBy("offer-note", fieldErrors.offer && "offer-error")}
          aria-invalid={fieldErrors.offer ? true : undefined}
          value={offer}
          onChange={(e) => setOffer(e.target.value)}
          autoComplete="off"
        />
        <FormNote id="offer-note">
          Consultation, coaching and advisory, or owner&apos;s-representative project
          management.
        </FormNote>
        <FieldError id="offer-error" messages={fieldErrors.offer} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="activities">Activities actually to be performed</Label>
        <Textarea
          id="activities"
          aria-describedby={describedBy("activities-note", fieldErrors.activities && "activities-error")}
          aria-invalid={fieldErrors.activities ? true : undefined}
          value={activities}
          onChange={(e) => setActivities(e.target.value)}
        />
        <FormNote id="activities-note">
          What you will actually do, not what was sold. The gap between those two is
          where advisory work turns into supervision without anybody deciding to.
        </FormNote>
        <FieldError id="activities-error" messages={fieldErrors.activities} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="regulatedActivities">Regulated-activity assessment</Label>
        <Textarea
          id="regulatedActivities"
          aria-describedby={describedBy("regulatedActivities-note", fieldErrors.regulatedActivities && "regulatedActivities-error")}
          aria-invalid={fieldErrors.regulatedActivities ? true : undefined}
          value={regulatedActivities}
          onChange={(e) => setRegulatedActivities(e.target.value)}
        />
        <FormNote id="regulatedActivities-note">
          Whether this could touch construction management or supervision, engineering,
          architecture, surveying, appraisal, brokerage, legal advice, inspection, or
          contracting. &ldquo;None identified&rdquo; is a real answer. Blank is not.
        </FormNote>
        <FieldError id="regulatedActivities-error" messages={fieldErrors.regulatedActivities} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="licensingDetermination">Licensing or registration determination</Label>
        <Textarea
          id="licensingDetermination"
          aria-describedby={describedBy("licensingDetermination-note", fieldErrors.licensingDetermination && "licensingDetermination-error")}
          aria-invalid={fieldErrors.licensingDetermination ? true : undefined}
          value={licensingDetermination}
          onChange={(e) => setLicensingDetermination(e.target.value)}
        />
        <FormNote id="licensingDetermination-note">
          Only when something above triggers it. Leave blank otherwise.
        </FormNote>
        <FieldError id="licensingDetermination-error" messages={fieldErrors.licensingDetermination} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="travelAuthorisationDetermination">
          Travel and work-authorisation determination
        </Label>
        <Textarea
          id="travelAuthorisationDetermination"
          aria-describedby={describedBy("travelAuthorisationDetermination-note", fieldErrors.travelAuthorisationDetermination && "travelAuthorisationDetermination-error")}
          aria-invalid={fieldErrors.travelAuthorisationDetermination ? true : undefined}
          value={travelAuthorisationDetermination}
          onChange={(e) => setTravelAuthorisationDetermination(e.target.value)}
        />
        <FormNote id="travelAuthorisationDetermination-note">
          Only for on-site work that needs it. Leave blank otherwise.
        </FormNote>
        <FieldError id="travelAuthorisationDetermination-error" messages={fieldErrors.travelAuthorisationDetermination} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="privacyConsideration">Privacy and data-transfer consideration</Label>
        <Textarea
          id="privacyConsideration"
          aria-describedby={describedBy("privacyConsideration-note", fieldErrors.privacyConsideration && "privacyConsideration-error")}
          aria-invalid={fieldErrors.privacyConsideration ? true : undefined}
          value={privacyConsideration}
          onChange={(e) => setPrivacyConsideration(e.target.value)}
        />
        <FormNote id="privacyConsideration-note">
          Required on every engagement, because every engagement handles personal data.
        </FormNote>
        <FieldError id="privacyConsideration-error" messages={fieldErrors.privacyConsideration} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="sanctionsConsideration">
          Sanctions and restricted-party consideration
        </Label>
        <Textarea
          id="sanctionsConsideration"
          aria-describedby={describedBy("sanctionsConsideration-note", fieldErrors.sanctionsConsideration && "sanctionsConsideration-error")}
          aria-invalid={fieldErrors.sanctionsConsideration ? true : undefined}
          value={sanctionsConsideration}
          onChange={(e) => setSanctionsConsideration(e.target.value)}
        />
        <FormNote id="sanctionsConsideration-note">
          Required on every engagement, including domestic ones: the practice and its
          owner are US persons either way.
        </FormNote>
        <FieldError id="sanctionsConsideration-error" messages={fieldErrors.sanctionsConsideration} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="taxConsideration">Tax, VAT, or GST question</Label>
        <Textarea
          id="taxConsideration"
          aria-describedby={describedBy("taxConsideration-note", fieldErrors.taxConsideration && "taxConsideration-error")}
          aria-invalid={fieldErrors.taxConsideration ? true : undefined}
          value={taxConsideration}
          onChange={(e) => setTaxConsideration(e.target.value)}
        />
        <FormNote id="taxConsideration-note">Only when material. Leave blank otherwise.</FormNote>
        <FieldError id="taxConsideration-error" messages={fieldErrors.taxConsideration} />
      </div>

      {/*
        The error goes on the fieldset, not on a radio. Six radios share one
        error, and naming any single one of them would be arbitrary and would
        only be announced if the user happened to land on that option. A
        fieldset maps to the `group` role, which carries both of these.
      */}
      <fieldset
        className="space-y-2"
        aria-describedby={describedBy(fieldErrors.disposition && "disposition-error")}
        aria-invalid={fieldErrors.disposition ? true : undefined}
      >
        <legend className="text-sm font-medium">Disposition</legend>
        <div className="space-y-2">
          {DISPOSITIONS.map((d) => (
            <label key={d.value} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="disposition"
                value={d.value}
                checked={disposition === d.value}
                onChange={() => setDisposition(d.value)}
                className="mt-1 h-4 w-4 flex-none accent-brand-red"
              />
              <span>
                <span className="font-medium">{d.label}</span>
                <span className="block text-xs text-muted-foreground">{d.hint}</span>
              </span>
            </label>
          ))}
        </div>
        <FieldError id="disposition-error" messages={fieldErrors.disposition} />
      </fieldset>

      {disposition === "proceed_with_bounded_scope" ? (
        <div className="space-y-1.5">
          <Label htmlFor="boundedScopeLimitation">The scope limitation</Label>
          <Textarea
            id="boundedScopeLimitation"
            aria-describedby={describedBy("boundedScopeLimitation-note", fieldErrors.boundedScopeLimitation && "boundedScopeLimitation-error")}
            aria-invalid={fieldErrors.boundedScopeLimitation ? true : undefined}
            value={boundedScopeLimitation}
            onChange={(e) => setBoundedScopeLimitation(e.target.value)}
          />
          <FormNote id="boundedScopeLimitation-note">
            Required. A bound nobody wrote down cannot be honoured later, and six months
            from now it will be indistinguishable from a plain proceed.
          </FormNote>
          <FieldError id="boundedScopeLimitation-error" messages={fieldErrors.boundedScopeLimitation} />
        </div>
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving..." : existing ? "Update review" : "Record review"}
        </Button>
        {existing ? (
          <span className="text-xs text-muted-foreground">
            Saving replaces the current determination and re-stamps your name and the
            time.
          </span>
        ) : null}
      </div>
    </form>
  );
}
