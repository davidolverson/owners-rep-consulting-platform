"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { useForm } from "react-hook-form";

import { describedBy } from "@/components/invoicing/form-utils";
import { PhoneConsent } from "@/components/leads/phone-consent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  RadioGroup,
  RadioGroupItem,
} from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { submitLead } from "@/lib/actions/submit-lead";
import { downscaleImage } from "@/lib/image-downscale";
import {
  budgetFromProjectValueBand,
  NETWORK_LEAD_SENTINELS,
} from "@/lib/leads-display";
import type { NetworkKey } from "@/lib/network";
import {
  networkRequestTypeLabels,
  networkRequestTypes,
} from "@/lib/validators/network";
import {
  clientRoleLabels,
  clientRoles,
  consultingEngagementLabels,
  consultingEngagements,
  leadInputSchema,
  MAX_PHOTOS,
  projectValueBandLabels,
  projectValueBands,
  timelineLabels,
  timelines,
  type LeadInput,
  type PhotoInput,
} from "@/lib/validators/lead";
import { cn } from "@/lib/utils";

type StagedPhoto = { preview: string; data: PhotoInput };

/**
 * THE consulting intake form. There is exactly one lead form on this site.
 *
 * A second form would have to re-implement the pre-hydration `action` guard,
 * the TCPA consent control, the honeypot, the min-fill-time stamp and the
 * source capture, and every one of those is a silent-failure bug the day
 * somebody forgets it. So there is not one.
 *
 * ⛔ THE `variant` PROP IS GONE, AND DELETING IT WAS THE FIX (2026-08-12).
 * It carried a `"remodel"` arm from the pre-spinoff site AND DEFAULTED TO IT,
 * so `<LeadForm />` with no props rendered the retired brand: a remodel
 * "Estimated Budget" question instead of the project-value band, and a submit
 * button reading "Pull Ticket →" - the CTA this brand replaced with "Book a
 * Time" on 2026-08-05. It also stamped `leadKind: "remodel"`, filing the lead
 * under the wrong business line.
 *
 * It was unreachable only because the single call site passed
 * `variant="consulting"` explicitly. A dead branch whose DEFAULT is the wrong
 * one is not dormant, it is armed: the next person to render this form the
 * obvious way gets the retired intake and nothing fails.
 *
 * ⚠️ `"remodel"` REMAINS A REAL `lead_kind` ENUM VALUE and must not be removed
 * from the data model. Pre-spinoff rows still carry it, the admin filters on
 * it, and `budgetLabels` still renders their stored budget. What is gone is
 * this site's ability to CREATE one, which it never should have had.
 */
/**
 * ⛔ REQUIRED. NO DEFAULT. THIS IS THE REPLACEMENT FOR `variant`, AND THE
 * WHOLE POINT IS THAT IT CANNOT BE OMITTED.
 *
 * `variant` was optional and defaulted to the retired remodel arm, so the
 * obvious way to render this form produced the wrong intake with nothing
 * failing. A required prop with no default makes the same mistake a TYPE
 * ERROR at every call site. tests/network-lead-form-intake-kind.test.ts
 * asserts the absence of a default and sweeps every `<LeadForm` in the tree
 * for it, because a default added later would restore exactly the old
 * failure.
 *
 * ⚠️ CORRECTED 2026-08-20. This named `tests/lead-form-intake-kind.test.ts`,
 * which did not exist. The prop was right; the guard the comment promised had
 * never been written, so the sentence was a claim with nothing under it - the
 * same shape as `getPublishedRate`'s docstring and the old logo comment. The
 * file it now names is real and passes.
 *
 * There is no "remodel" member. This site cannot create one - see the note
 * above - and adding the member back is what would let it.
 */
export type LeadIntakeKind = "consulting" | "network";

/** A published destination, as the intake needs it. Key is the stored value. */
export type LeadFormDestination = { key: NetworkKey; title: string };

export type LeadFormProps = {
  /** Which intake this is. Required, no default: see LeadIntakeKind. */
  intakeKind: LeadIntakeKind;
  /**
   * The destinations a network enquiry may name. Server-supplied from the
   * PUBLISHED rows, never from the client - the action re-checks publication
   * anyway, and an unpublished destination must not even be offerable.
   */
  destinations?: LeadFormDestination[];
  /** Where to send the browser after a successful submit. */
  successHref?: string;
  /**
   * Attribution to record when the URL carries no ?ref, no UTM and no off-site
   * referrer - i.e. somebody who navigated to the consulting intake from inside
   * the site. Without this those submissions read as "Direct" and the practice
   * looks like it generates nothing.
   */
  defaultSource?: string;
};

/**
 * Derive a compact attribution string from the URL + referrer, captured once
 * at mount. Priority: explicit ?ref tag (e.g. realtor pages link
 * /get-a-quote?ref=realtor) > UTM params > off-site referrer host >
 * page-supplied default > direct.
 */
function deriveLeadSource(
  params: URLSearchParams,
  defaultSource?: string,
): string {
  const ref = params.get("ref");
  if (ref) return `ref:${ref}`.slice(0, 160);

  const utmSource = params.get("utm_source");
  if (utmSource) {
    const parts = [utmSource, params.get("utm_medium"), params.get("utm_campaign")]
      .filter(Boolean)
      .join("/");
    return `utm:${parts}`.slice(0, 160);
  }

  if (typeof document !== "undefined" && document.referrer) {
    try {
      const u = new URL(document.referrer);
      if (u.hostname && u.hostname !== window.location.hostname) {
        return `referrer:${u.hostname}`.slice(0, 160);
      }
    } catch {
      // malformed referrer — treat as direct
    }
  }
  return defaultSource ? defaultSource.slice(0, 160) : "";
}

/**
 * Blocks the native pre-hydration submit.
 *
 * A `<form onSubmit={...}>` with no `action` still has a browser default: click
 * the button before React hydrates and the browser performs a native GET to the
 * current URL with every named input as a query parameter — name, email and
 * phone into the address bar, browser history, the CDN log and the server log.
 *
 * React renders a function `action` as `action="javascript:throw ..."`, which
 * kills that default in the static HTML. Post-hydration this function never
 * runs: react-hook-form's handleSubmit calls preventDefault, and React skips a
 * function action on an already-defaulted submit event.
 */
function blockNativeSubmit() {
  /* intentionally empty — see comment above */
}

type FieldError = string | undefined;

/**
 * `role="alert"` announces the message; `id` is what lets the field POINT at
 * it. Without the pairing a screen-reader user hears that something is wrong
 * and, on returning to the field, is told only that it is invalid - never
 * which rule it broke. Callers pass the field name and set
 * aria-describedby to the same value.
 */
function FieldErrorText({
  message,
  fieldId,
}: {
  message: FieldError;
  fieldId?: string;
}) {
  if (!message) return null;
  return (
    <p
      id={fieldId ? `${fieldId}-error` : undefined}
      role="alert"
      className="mono-label-xs text-brand-red"
    >
      ⚠ {message}
    </p>
  );
}

/**
 * `id` exists so a radio GROUP can point at this label with aria-labelledby.
 *
 * A <fieldset>/<legend> names the fieldset. It does NOT name a Radix
 * <RadioGroup>, which renders its own `role="radiogroup"` element INSIDE the
 * fieldset - so the group a screen reader actually lands on was anonymous while
 * the visible question sat right above it, unassociated. `htmlFor` cannot solve
 * it either: a group is not a labelable element.
 */
function FieldLabel({
  id,
  htmlFor,
  children,
  required,
}: {
  id?: string;
  htmlFor?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <Label htmlFor={htmlFor} className="mono-label flex items-center gap-2">
      {/*
       * The id sits on the TEXT span, not the <Label>. A group pointed at the
       * whole label inherits the "REQ" badge into its accessible name, so the
       * group announced as "Preferred Start REQ". Requiredness belongs in
       * aria-required on the control, not in the middle of its name.
       */}
      <span id={id}>{children}</span>
      {required ? (
        <span className="text-brand-red text-[10px] tracking-[0.14em]">REQ</span>
      ) : null}
    </Label>
  );
}

export function LeadForm({
  intakeKind,
  destinations = [],
  successHref,
  defaultSource,
}: LeadFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isNetwork = intakeKind === "network";
  // /get-a-quote/success was deleted in the 2026-08-05 consulting-only spinoff
  // and returns 404. It survived here as the non-consulting fallback, so any
  // future reuse of this form would have sent a successful submitter to a dead
  // page. Each intake now names its own receipt explicitly.
  const doneHref =
    successHref ??
    (isNetwork ? "/network/inquiry/success" : "/consulting/inquiry/success");

  /**
   * The destination a card CTA asked for, honoured only if it is one this
   * form was actually given.
   *
   * ⛔ The query string is not evidence. `?destination=` is attacker-supplied,
   * so it is matched against the server-supplied published list here, and the
   * action checks publication again at write time. Neither check alone is
   * enough: this one stops a preselected draft appearing in the control, and
   * that one stops a submission that never used the control at all.
   */
  const requested = searchParams.get("destination");
  const preselected =
    requested && destinations.some((d) => d.key === requested)
      ? (requested as NetworkKey)
      : destinations.length === 1
        ? destinations[0]!.key
        : undefined;

  const form = useForm<LeadInput>({
    resolver: zodResolver(leadInputSchema),
    defaultValues: {
      fullName: "",
      email: "",
      phone: "",
      // Unticked by default. A pre-ticked box is not consent.
      phoneConsent: false,
      // Neither intake shows a service catalog, so this is always "other" and
      // never user-facing. On a network row it is a documented SENTINEL and
      // the server sets it independently - see NETWORK_LEAD_SENTINELS.
      serviceType: "other",
      // A network enquiry is not about a site, so it is never asked where.
      // The server stores the sentinel; the client sends the same value so
      // the two agree and the min-length rule still passes.
      projectLocation: isNetwork
        ? NETWORK_LEAD_SENTINELS.projectLocation
        : "",
      projectDetails: "",
      // Neither intake shows a budget control. Consulting mirrors it from the
      // project-value band; network has no budget at all. "not_sure" is the
      // honest starting point for both.
      estimatedBudget: "not_sure",
      preferredTimeline: "within_30_days",
      leadKind: isNetwork ? "network" : "consulting",
      // Engagement and role start EMPTY, not on a guess. A preselected
      // "Homeowner" is an answer nobody gave, and it lands in the admin looking
      // exactly like one they did. On the network intake they must stay
      // undefined entirely: the server REJECTS a network payload carrying a
      // construction answer rather than dropping it.
      projectValueBand: isNetwork ? undefined : ("not_sure" as const),
      networkInterestKey: isNetwork ? preselected : undefined,
      // Same rule: what they are asking for is a real answer, so it is not
      // pre-picked either.
      networkRequestType: undefined,
    },
  });

  const [formError, setFormError] = useState<string | null>(null);
  const [photos, setPhotos] = useState<StagedPhoto[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // Captured at first render; used server-side as a min-fill-time check.
  const formLoadedAtRef = useRef<number>(Date.now());
  const honeypotRef = useRef<HTMLInputElement>(null);
  // Attribution captured once at mount (ref tag / UTM / referrer).
  const sourceRef = useRef<string | null>(null);
  if (sourceRef.current === null) {
    sourceRef.current = deriveLeadSource(
      new URLSearchParams(searchParams.toString()),
      defaultSource,
    );
  }
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = form;

  // No `estimatedBudget` watch: nothing renders it. It is still SUBMITTED - the
  // column is NOT NULL and six admin and email surfaces read it - but it is
  // written by the project-value handler below, never chosen directly. The
  // control that let a visitor pick it was the retired remodel fieldset.
  const preferredTimeline = watch("preferredTimeline");
  const consultingEngagement = watch("consultingEngagement");
  const clientRole = watch("clientRole");
  const projectValueBand = watch("projectValueBand");
  const networkInterestKey = watch("networkInterestKey");
  const networkRequestType = watch("networkRequestType");
  // Watched so the consent control can clear itself when the number changes.
  const phone = watch("phone");
  const phoneConsent = watch("phoneConsent");

  const onPhoneConsentChange = useCallback(
    (next: boolean) => setValue("phoneConsent", next),
    [setValue],
  );

  async function onPickPhotos(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    // Reset so picking the same file again re-fires onChange.
    e.target.value = "";
    if (files.length === 0) return;

    setPhotoError(null);
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      setPhotoError(`You can attach up to ${MAX_PHOTOS} photos.`);
      return;
    }

    const images = files.filter((f) => f.type.startsWith("image/"));
    const slice = images.slice(0, room);

    setPhotoBusy(true);
    try {
      const processed: StagedPhoto[] = [];
      for (const f of slice) {
        const data = await downscaleImage(f);
        processed.push({
          preview: `data:${data.contentType};base64,${data.dataBase64}`,
          data,
        });
      }
      setPhotos((prev) => [...prev, ...processed]);
      if (images.length > room) {
        setPhotoError(
          `Added the first ${room} — that's the ${MAX_PHOTOS}-photo limit.`,
        );
      }
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : "Couldn't process those photos.",
      );
    } finally {
      setPhotoBusy(false);
    }
  }

  function removePhoto(index: number) {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
    setPhotoError(null);
  }

  async function onSubmit(values: LeadInput) {
    setFormError(null);
    const result = await submitLead({
      ...values,
      photos: photos.map((p) => p.data),
      source: sourceRef.current || undefined,
      _honeypot: honeypotRef.current?.value ?? "",
      _formLoadedAt: formLoadedAtRef.current,
    });

    if (!result.ok) {
      setFormError(result.error);
      if (result.fieldErrors) {
        for (const [field, messages] of Object.entries(result.fieldErrors)) {
          form.setError(field as keyof LeadInput, {
            type: "server",
            message: messages[0],
          });
        }
      }
      return;
    }

    router.push(doneHref);
  }

  /**
   * Section letters, in one place so the legends can never disagree with each
   * other. A is the contact fieldset. The network intake has fewer sections,
   * so they are numbered from the same source rather than hard-coded twice -
   * a second hard-coded list is how a form ends up going A, B, D.
   */
  const sectionOrder = isNetwork
    ? ["destination", "scope", "timeline"]
    : ["engagement", "scope", "value", "timeline", "photos"];
  const sec: Record<string, string> = Object.fromEntries(
    // "A" is CONTACT, always first, so the rest start at "B".
    sectionOrder.map((name, i) => [name, String.fromCharCode(66 + i)]),
  );

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={handleSubmit(onSubmit)}
      className="space-y-8"
      noValidate
    >
      {/* Honeypot — bots fill it, humans don't. Visually hidden, hidden
          from assistive tech, kept out of the tab order. Position absolute
          + opacity 0 (not display:none) so dumb bots still see it. */}
      <div
        aria-hidden="true"
        className="absolute -left-[9999px] top-auto h-0 w-0 overflow-hidden"
      >
        <label htmlFor="lc-company-website">
          Company website (leave blank)
        </label>
        <input
          ref={honeypotRef}
          id="lc-company-website"
          name="company_website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          defaultValue=""
        />
      </div>

      {/* Contact */}
      <fieldset className="space-y-5" disabled={isSubmitting}>
          <legend className="mono-label-xs text-brand-red mb-2">A · CONTACT</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <FieldLabel htmlFor="fullName" required>
              Full Name
            </FieldLabel>
            <Input
              id="fullName"
              autoComplete="name"
              aria-invalid={!!errors.fullName}
              aria-describedby={errors.fullName ? "fullName-error" : undefined}
              {...register("fullName")}
            />
            <FieldErrorText message={errors.fullName?.message} fieldId="fullName" />
          </div>

          <div className="space-y-2">
            <FieldLabel htmlFor="email" required>
              Email
            </FieldLabel>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? "email-error" : undefined}
              {...register("email")}
            />
            <FieldErrorText message={errors.email?.message} fieldId="email" />
          </div>

          <div className="space-y-2">
            <FieldLabel htmlFor="phone" required>
              Phone
            </FieldLabel>
            <Input
              id="phone"
              type="tel"
              autoComplete="tel"
              placeholder="(555) 555-0123"
              aria-invalid={!!errors.phone}
              aria-describedby={errors.phone ? "phone-error" : undefined}
              {...register("phone")}
            />
            <FieldErrorText message={errors.phone?.message} fieldId="phone" />
          </div>

          {/* ⛔ Not asked on the network intake. A question about somebody
              else's business has no project site, and asking for one would
              produce an answer the admin then has to ignore. The column is
              NOT NULL, so it carries a documented sentinel instead - see
              NETWORK_LEAD_SENTINELS. */}
          {isNetwork ? null : (
            <div className="space-y-2">
              <FieldLabel htmlFor="projectLocation" required>
                Project Location
              </FieldLabel>
              <Input
                id="projectLocation"
                autoComplete="address-level2"
                placeholder="City, address, or general area"
                aria-invalid={!!errors.projectLocation}
                aria-describedby={errors.projectLocation ? "projectLocation-error" : undefined}
                {...register("projectLocation")}
              />
              <FieldErrorText message={errors.projectLocation?.message} fieldId="projectLocation" />
            </div>
          )}
        </div>

        {/* TCPA. Optional on purpose — leaving it unticked still submits, and
            the lead is stored call-only. See components/leads/phone-consent.tsx. */}
        <PhoneConsent
          phone={phone}
          checked={phoneConsent === true}
          onChange={onPhoneConsentChange}
          describedById="phoneConsent-note"
        />
        <p id="phoneConsent-note" className="mono-label-xs text-muted-foreground -mt-2">
          Optional. Leave it unticked and we&apos;ll still get your request —
          we&apos;ll just email you or return your call instead of texting.
        </p>
      </fieldset>

      {/* Destination + what they are asking for. Network intake only.

          BOTH ARE REQUIRED, and neither is pre-picked beyond a destination the
          visitor themselves clicked through on. "Which door" and "what do you
          actually want" are the two things that make this routable, and a
          guessed answer to either is worse than an empty one: an assumed
          "introduction" commits somebody who never agreed to take it. */}
      {isNetwork ? (
        <fieldset
          className="space-y-5"
          disabled={isSubmitting}
          aria-describedby="destination-group-note"
        >
          <legend className="mono-label-xs text-brand-red mb-2">
            {sec.destination} · DESTINATION
          </legend>

          <div className="space-y-2">
            <FieldLabel htmlFor="networkInterestKey" required>
              Which destination
            </FieldLabel>
            <Select
              value={networkInterestKey ?? ""}
              onValueChange={(v) =>
                setValue(
                  "networkInterestKey",
                  v as NonNullable<LeadInput["networkInterestKey"]>,
                  { shouldValidate: true },
                )
              }
            >
              <SelectTrigger
                id="networkInterestKey"
                aria-invalid={errors.networkInterestKey ? true : undefined}
                aria-describedby={
                  errors.networkInterestKey
                    ? "networkInterestKey-error"
                    : undefined
                }
              >
                <SelectValue placeholder="Pick one" />
              </SelectTrigger>
              <SelectContent>
                {destinations.map((d) => (
                  <SelectItem key={d.key} value={d.key}>
                    {d.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldErrorText
              message={errors.networkInterestKey?.message}
              fieldId="networkInterestKey"
            />
          </div>

          <div className="space-y-3">
            <FieldLabel id="networkRequestType-label" required>
              What are you asking for
            </FieldLabel>
            <RadioGroup
              aria-labelledby="networkRequestType-label"
              aria-required
              aria-invalid={errors.networkRequestType ? true : undefined}
              aria-describedby={describedBy(
                "destination-group-note",
                errors.networkRequestType && "networkRequestType-error",
              )}
              value={networkRequestType ?? ""}
              onValueChange={(v) =>
                setValue(
                  "networkRequestType",
                  v as NonNullable<LeadInput["networkRequestType"]>,
                  { shouldValidate: true },
                )
              }
              className="grid grid-cols-1 gap-0 -mt-px"
            >
              {networkRequestTypes.map((t) => (
                <Label
                  key={t}
                  htmlFor={`request-${t}`}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 border px-4 py-3 text-sm transition-colors -mr-px -mb-px",
                    networkRequestType === t
                      ? "border-brand-red bg-brand-red text-primary-foreground z-10 relative"
                      : "border-border bg-background text-muted-foreground hover:text-foreground hover:border-foreground",
                  )}
                >
                  <RadioGroupItem id={`request-${t}`} value={t} />
                  <span className="font-mono uppercase tracking-wide">
                    {networkRequestTypeLabels[t]}
                  </span>
                </Label>
              ))}
            </RadioGroup>
            <FieldErrorText
              message={errors.networkRequestType?.message}
              fieldId="networkRequestType"
            />
          </div>

          {/* ⛔ Promises nothing. An introduction depends on the destination
              agreeing to take it, and this form must not commit them. */}
          <p
            id="destination-group-note"
            className="mono-label-xs text-muted-foreground -mt-2"
          >
            Asking for an introduction is a request, not a booking. Alex will
            tell you plainly if the network is not the right fit.
          </p>
        </fieldset>
      ) : null}

      {/* Engagement. Consulting intake only.
          The note under this group describes both selects rather than either
          one, so it is named by the group instead of being duplicated onto
          each control. */}
      {isNetwork ? null : (
        <fieldset
          className="space-y-5"
          disabled={isSubmitting}
          aria-describedby="engagement-group-note"
        >
          <legend className="mono-label-xs text-brand-red mb-2">
            {sec.engagement} · ENGAGEMENT
          </legend>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <FieldLabel htmlFor="clientRole">Who you are</FieldLabel>
              <Select
                value={clientRole ?? ""}
                onValueChange={(v) =>
                  setValue("clientRole", v as NonNullable<LeadInput["clientRole"]>, {
                    shouldValidate: true,
                  })
                }
              >
                <SelectTrigger id="clientRole">
                  <SelectValue placeholder="Pick one" />
                </SelectTrigger>
                <SelectContent>
                  {clientRoles.map((r) => (
                    <SelectItem key={r} value={r}>
                      {clientRoleLabels[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <FieldLabel htmlFor="consultingEngagement">
                What you need
              </FieldLabel>
              <Select
                value={consultingEngagement ?? ""}
                onValueChange={(v) =>
                  setValue(
                    "consultingEngagement",
                    v as NonNullable<LeadInput["consultingEngagement"]>,
                    { shouldValidate: true },
                  )
                }
              >
                <SelectTrigger id="consultingEngagement">
                  <SelectValue placeholder="Pick one" />
                </SelectTrigger>
                <SelectContent>
                  {consultingEngagements.map((e) => (
                    <SelectItem key={e} value={e}>
                      {consultingEngagementLabels[e]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p id="engagement-group-note" className="mono-label-xs text-muted-foreground -mt-2">
            Both optional. If you don&apos;t know yet, leave them and say so in
            the details.
          </p>
        </fieldset>
      )}

      {/* Scope */}
      <fieldset className="space-y-5" disabled={isSubmitting}>
        <legend className="mono-label-xs text-brand-red mb-2">
          {sec.scope} · {isNetwork ? "WHAT YOU WANT" : "SCOPE"}
        </legend>

        <div className="space-y-2">
          <FieldLabel htmlFor="projectDetails" required>
            {isNetwork ? "What are you trying to accomplish" : "Project Details"}
          </FieldLabel>
          <Textarea
            id="projectDetails"
            rows={5}
            placeholder={
              isNetwork
                ? "What you are looking for, where you are in the process, and anything that would help point you at the right door."
                : "Where the project stands, what has gone sideways, and what you want a second set of eyes on."
            }
            aria-invalid={!!errors.projectDetails}
              aria-describedby={errors.projectDetails ? "projectDetails-error" : undefined}
            {...register("projectDetails")}
          />
          <FieldErrorText message={errors.projectDetails?.message} fieldId="projectDetails" />
        </div>
      </fieldset>

      {/* Project value. Consulting intake only. NOT a fee budget - see the
          note inside. The retired remodel "Estimated Budget" radio set used to
          sit in the else branch here; it asked a question this practice does
          not price on. A network enquiry has no project to size at all. */}
      {isNetwork ? null : (
        <fieldset className="space-y-3" disabled={isSubmitting}>
          <legend className="mono-label-xs text-brand-red mb-2">
            {sec.value} · PROJECT VALUE
          </legend>
          <FieldLabel id="projectValueBand-label">
            Roughly what is the project worth?
          </FieldLabel>
          <p
            id="projectValueBand-note"
            className="text-sm text-muted-foreground -mt-1"
          >
            Not a fee budget. Consulting is billed by the hour, so this is just
            the size of the thing being built.
          </p>
          {/* The error belongs to the whole radio set, not to any one option,
              so the group names it rather than each input repeating it. The
              label and the hint are pointed at explicitly: the surrounding
              <legend> names the fieldset, not this radiogroup. */}
          <RadioGroup
            aria-labelledby="projectValueBand-label"
            aria-invalid={errors.projectValueBand ? true : undefined}
            aria-describedby={describedBy(
              "projectValueBand-note",
              errors.projectValueBand && "projectValueBand-error",
            )}
            value={projectValueBand ?? "not_sure"}
            onValueChange={(v) => {
              const band = v as NonNullable<LeadInput["projectValueBand"]>;
              setValue("projectValueBand", band, { shouldValidate: true });
              // leads.estimated_budget is NOT NULL and is read on six admin and
              // email surfaces. Mirror it from the band so a consulting row is
              // never missing one. The server re-derives this independently -
              // see submit-lead.ts - so a tampered client cannot store a budget
              // that contradicts the band.
              setValue("estimatedBudget", budgetFromProjectValueBand(band), {
                shouldValidate: true,
              });
            }}
            className="grid grid-cols-2 gap-0 sm:grid-cols-5 -mt-px"
          >
            {projectValueBands.map((b) => (
              <Label
                key={b}
                htmlFor={`value-${b}`}
                className={cn(
                  "flex cursor-pointer items-center justify-center border px-3 py-3 text-center text-sm font-mono uppercase tracking-wide transition-colors -mr-px -mb-px",
                  projectValueBand === b
                    ? "border-brand-red bg-brand-red text-primary-foreground z-10 relative"
                    : "border-border bg-background text-muted-foreground hover:text-foreground hover:border-foreground",
                )}
              >
                <RadioGroupItem
                  id={`value-${b}`}
                  value={b}
                  className="sr-only"
                />
                {projectValueBandLabels[b]}
              </Label>
            ))}
          </RadioGroup>
          <FieldErrorText
            message={errors.projectValueBand?.message}
            fieldId="projectValueBand"
          />
        </fieldset>
      )}

      {/* Timeline */}
      <fieldset className="space-y-3" disabled={isSubmitting}>
        <legend className="mono-label-xs text-brand-red mb-2">
          {sec.timeline} · TIMELINE
        </legend>
        <FieldLabel id="preferredTimeline-label" required>
          Preferred Start
        </FieldLabel>
        <RadioGroup
          aria-labelledby="preferredTimeline-label"
          aria-required
          aria-invalid={errors.preferredTimeline ? true : undefined}
          aria-describedby={
            errors.preferredTimeline ? "preferredTimeline-error" : undefined
          }
          value={preferredTimeline}
          onValueChange={(v) =>
            setValue(
              "preferredTimeline",
              v as LeadInput["preferredTimeline"],
              { shouldValidate: true },
            )
          }
          className="grid grid-cols-1 gap-0 sm:grid-cols-2 -mt-px"
        >
          {timelines.map((t) => (
            <Label
              key={t}
              htmlFor={`timeline-${t}`}
              className={cn(
                "flex cursor-pointer items-center gap-3 border px-4 py-3 text-sm transition-colors -mr-px -mb-px",
                preferredTimeline === t
                  ? "border-brand-red bg-brand-red text-primary-foreground z-10 relative"
                  : "border-border bg-background text-muted-foreground hover:text-foreground hover:border-foreground",
              )}
            >
              <RadioGroupItem id={`timeline-${t}`} value={t} />
              <span className="font-mono uppercase tracking-wide">
                {timelineLabels[t]}
              </span>
            </Label>
          ))}
        </RadioGroup>
        <FieldErrorText
          message={errors.preferredTimeline?.message}
          fieldId="preferredTimeline"
        />
      </fieldset>

      {/* Photos (optional). Consulting intake only: a network enquiry is not
          about a site, so there is nothing to photograph - and the server
          REJECTS a network payload that carries photos rather than dropping
          them, so offering the control would produce a dead end. */}
      {isNetwork ? null : (
      <fieldset className="space-y-3" disabled={isSubmitting}>
        <legend className="mono-label-xs text-brand-red mb-2">
          {sec.photos} · PHOTOS <span className="opacity-60">(OPTIONAL)</span>
        </legend>
        <FieldLabel>Site Photos</FieldLabel>
        <p className="text-sm text-muted-foreground -mt-1">
          Plans, the punch list, the thing that isn&apos;t right. Up to{" "}
          {MAX_PHOTOS}. We shrink them on your device before upload.
        </p>

        <label
          className={cn(
            "flex cursor-pointer items-center justify-center border border-dashed border-border-strong bg-background px-4 py-6 text-center mono-label-xs transition-colors hover:border-foreground hover:text-foreground",
            (photoBusy || photos.length >= MAX_PHOTOS) &&
              "pointer-events-none opacity-50",
          )}
        >
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            aria-invalid={photoError ? true : undefined}
            aria-describedby={photoError ? "photos-error" : undefined}
            onChange={onPickPhotos}
            disabled={photoBusy || photos.length >= MAX_PHOTOS}
          />
          {photoBusy
            ? "Processing photos…"
            : photos.length >= MAX_PHOTOS
              ? `Photo limit reached (${MAX_PHOTOS})`
              : "+ Add photos"}
        </label>

        {photoError ? (
          <FieldErrorText message={photoError} fieldId="photos" />
        ) : null}

        {photos.length > 0 ? (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {photos.map((p, i) => (
              <li
                key={i}
                className="relative aspect-square overflow-hidden border border-border"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.preview}
                  alt={`Site photo ${i + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => removePhoto(i)}
                  aria-label={`Remove photo ${i + 1}`}
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center bg-foreground/80 text-background text-xs leading-none hover:bg-brand-red"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </fieldset>
      )}

      {/* Submit */}
      {formError ? (
        <div
          role="alert"
          className="border border-brand-red bg-brand-red/5 px-4 py-3 mono-label text-brand-red"
        >
          ⚠ {formError}
        </div>
      ) : null}

      <div className="flex flex-col gap-4 border-t border-brand-red/40 pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="mono-label-xs text-muted-foreground max-w-md">
          By submitting you agree to be contacted about this request and
          accept our{" "}
          <Link
            href="/privacy"
            className="underline-offset-2 hover:underline hover:text-foreground"
          >
            privacy policy
          </Link>
          {" "}and{" "}
          <Link
            href="/terms"
            className="underline-offset-2 hover:underline hover:text-foreground"
          >
            terms
          </Link>
          {/* ⛔ NOT "Quote inside one business day", which is what the retired
              remodel branch said here. This practice bills hourly and never
              quotes; tests/no-quote-funnel-copy.test.ts guards the phrasing. */}
          . First response inside one business day.
          {isNetwork ? (
            <>
              {" "}
              Linked destinations are separate businesses. Their own terms and
              privacy practices apply.
            </>
          ) : null}
        </p>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={isSubmitting || photoBusy}
        >
          {isSubmitting
            ? "Sending…"
            : "Send Request →"}
        </Button>
      </div>
    </form>
  );
}
