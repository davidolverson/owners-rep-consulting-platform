"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createNetworkEntry, updateNetworkEntry } from "@/lib/actions/network";
import type { NetworkEntry } from "@/lib/db/schema/network";
import {
  isNetworkKey,
  NETWORK_DISPLAY_NAMES,
  NETWORK_HOSTS,
  NETWORK_KEYS,
} from "@/lib/network";
import {
  networkEntryInputSchema,
  type NetworkEntryInput,
} from "@/lib/validators/network";

/**
 * The select control, matched to the testimonial editor.
 *
 * Admin surfaces round their corners; the marketing side does not. Copying the
 * class string from components/admin/testimonial-form.tsx rather than inventing
 * one keeps the two editors from drifting into two different-looking forms.
 */
const selectCls =
  "w-full rounded-md border border-border bg-card px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-brand-blue";

/**
 * The fields this form actually owns.
 *
 * A server fieldErrors map is keyed by whatever path the validator produced,
 * including "_form" for issues that belong to no field at all. Calling setError
 * with a name the form never registered attaches the message to nothing: the
 * operator reads "Please fix the highlighted fields" with nothing highlighted
 * and no way to find out what broke. Anything not in this list is promoted to
 * the alert region instead of being dropped.
 */
const FORM_FIELDS = [
  "key",
  "title",
  "eyebrow",
  "relationshipLabel",
  "summary",
  "locationLabel",
  "externalUrl",
  "primaryCtaLabel",
  "secondaryCtaEnabled",
  "priceLabel",
  "priceQualification",
  "priceSourceNote",
  "priceValidThrough",
  "priceConfirmed",
  "imageKey",
  "imageAlt",
  "mediaRightsNote",
  "disclosure",
  "displayOrder",
  "featured",
  "published",
] as const satisfies readonly (keyof NetworkEntryInput)[];

function isFormField(name: string): name is keyof NetworkEntryInput {
  return (FORM_FIELDS as readonly string[]).includes(name);
}

/**
 * role="alert" announces the message; the id is what lets the input POINT at it.
 *
 * Without the pairing a screen-reader user hears that something went wrong and,
 * on returning to the field, is told only that it is invalid - never which rule
 * it broke. Every caller sets aria-describedby to the same id.
 */
function FieldError({
  fieldId,
  message,
}: {
  fieldId: string;
  message?: string;
}) {
  if (!message) return null;
  return (
    <p id={`${fieldId}-error`} role="alert" className="text-xs text-brand-red">
      {message}
    </p>
  );
}

/**
 * A stored timestamp rendered without a locale.
 *
 * toLocaleDateString resolves against the server timezone during SSR and the
 * operator timezone during hydration, so the two renders disagree and React
 * throws the markup away. An ISO day is the same string in both places.
 */
function isoDay(value: Date | null): string {
  if (!value) return "";
  return value.toISOString().slice(0, 10);
}

export function NetworkEntryForm({
  entry,
}: {
  entry?: NetworkEntry;
}): React.JSX.Element {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);

  /**
   * A key the code no longer recognises is not quietly rewritten.
   *
   * key is a varchar in the database, so a row can hold a value that is no
   * longer in NETWORK_KEYS - a destination retired in code, or a hand-edited
   * row. Falling back to the first key would silently repoint somebody else's
   * business on the next save, so it starts empty and the operator must pick.
   */
  const existingKey = isNetworkKey(entry?.key) ? entry.key : undefined;

  const form = useForm<NetworkEntryInput>({
    resolver: zodResolver(networkEntryInputSchema),
    defaultValues: {
      key: existingKey,
      title: entry?.title ?? "",
      eyebrow: entry?.eyebrow ?? "",
      relationshipLabel: entry?.relationshipLabel ?? "",
      summary: entry?.summary ?? "",
      locationLabel: entry?.locationLabel ?? "",
      externalUrl: entry?.externalUrl ?? "",
      primaryCtaLabel: entry?.primaryCtaLabel ?? "",
      secondaryCtaEnabled: entry?.secondaryCtaEnabled ?? false,
      priceLabel: entry?.priceLabel ?? "",
      priceQualification: entry?.priceQualification ?? "",
      priceSourceNote: entry?.priceSourceNote ?? "",
      priceValidThrough: isoDay(entry?.priceValidThrough ?? null),
      priceConfirmed: !!entry?.priceConfirmedAt,
      imageKey: entry?.imageKey ?? "",
      imageAlt: entry?.imageAlt ?? "",
      mediaRightsNote: entry?.mediaRightsNote ?? "",
      disclosure: entry?.disclosure ?? "",
      displayOrder: entry?.displayOrder ?? 0,
      featured: entry?.featured ?? false,
      // Drafts are the default. A new row must not become a public statement
      // about somebody else's business the moment somebody types it.
      published: entry?.published ?? false,
    },
  });

  const {
    register,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const selectedKey = watch("key");
  const requiredHost = isNetworkKey(selectedKey)
    ? NETWORK_HOSTS[selectedKey]
    : null;
  const priceLabel = watch("priceLabel");
  const hasPrice = !!priceLabel?.trim();
  const imageKey = watch("imageKey");
  const hasImage = !!imageKey?.trim();

  async function onSubmit(values: NetworkEntryInput) {
    setFormError(null);

    const result = entry
      ? await updateNetworkEntry(entry.id, values)
      : await createNetworkEntry(values);

    if (!result.ok) {
      /**
       * The server sentence, verbatim.
       *
       * The one-published-featured rule is a unique index, so a collision comes
       * back as an already-translated message ("Another published entry is
       * already the featured one. Unfeature that one first.") and never as a
       * field error. Pre-checking it here with a query would race the other
       * admin tab and still be wrong; replacing the text with a generic
       * "Couldn't save" would delete the one instruction that fixes it.
       */
      setFormError(result.error);
      for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
        const message = messages[0];
        if (!message) continue;
        if (!isFormField(field)) {
          // Appended, not discarded. `result.error` is already set above, so a
          // `?? message` fallback here would never fire and a "_form" issue
          // would vanish between the server and the screen.
          setFormError((prev) =>
            prev && prev !== message ? `${prev} ${message}` : message,
          );
          continue;
        }
        setError(field, { type: "server", message });
      }
      return;
    }

    router.push("/admin/network");
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
      {/* ---- Identity ---------------------------------------------------- */}
      <fieldset className="space-y-5">
        <legend className="text-sm font-semibold tracking-tight">
          Identity
        </legend>

        <div className="space-y-1.5">
          <Label htmlFor="key">Destination</Label>
          {/*
            A SELECT, never a text box.
            The key is what analytics events and network leads store, and the
            key is what decides which host the link below may point at. A
            free-text key is unbounded analytics cardinality on one side, and
            paired with a free-text URL it is an open redirect with an editor on
            top on the other. The five destinations live in lib/network.ts on
            purpose; adding a sixth is a code change.
          */}
          <select
            id="key"
            className={selectCls}
            aria-invalid={errors.key ? true : undefined}
            aria-describedby={errors.key ? "key-error" : undefined}
            {...register("key")}
          >
            <option value="">Pick a destination</option>
            {NETWORK_KEYS.map((k) => (
              <option key={k} value={k}>
                {NETWORK_DISPLAY_NAMES[k]}
              </option>
            ))}
          </select>
          <FieldError fieldId="key" message={errors.key?.message} />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              placeholder="Example Homes"
              aria-invalid={errors.title ? true : undefined}
              aria-describedby={errors.title ? "title-error" : undefined}
              {...register("title")}
            />
            <FieldError fieldId="title" message={errors.title?.message} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="eyebrow">Eyebrow</Label>
            <Input
              id="eyebrow"
              placeholder="Land development"
              aria-invalid={errors.eyebrow ? true : undefined}
              aria-describedby={errors.eyebrow ? "eyebrow-error" : undefined}
              {...register("eyebrow")}
            />
            <FieldError fieldId="eyebrow" message={errors.eyebrow?.message} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="relationshipLabel">Relationship label</Label>
            <Input
              id="relationshipLabel"
              placeholder="Third-party development we link to"
              aria-invalid={errors.relationshipLabel ? true : undefined}
              aria-describedby={
                errors.relationshipLabel ? "relationshipLabel-error" : undefined
              }
              {...register("relationshipLabel")}
            />
            <p className="text-xs text-muted-foreground">
              What Acme Advisory actually is to this business, in
              public words. This is a disclosure, not marketing.
            </p>
            <FieldError
              fieldId="relationshipLabel"
              message={errors.relationshipLabel?.message}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="locationLabel">Location label (optional)</Label>
            <Input
              id="locationLabel"
              // ⛔ NOT a county name. tests/public-claims.test.ts
              // sweeps shipped source for the counties this practice must not
              // be read as claiming to serve, and it does not care that this
              // one was "only a placeholder" - a service-area claim in an
              // admin form is still a service-area claim in the bundle. The
              // example is a destination that is genuinely in scope instead.
              placeholder="COASTAL REGION · INTERNATIONAL"
              aria-invalid={errors.locationLabel ? true : undefined}
              aria-describedby={
                errors.locationLabel ? "locationLabel-error" : undefined
              }
              {...register("locationLabel")}
            />
            <FieldError
              fieldId="locationLabel"
              message={errors.locationLabel?.message}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="summary">Summary</Label>
          <Textarea
            id="summary"
            rows={4}
            placeholder="One or two sentences a visitor reads on the card."
            aria-invalid={errors.summary ? true : undefined}
            aria-describedby={errors.summary ? "summary-error" : undefined}
            {...register("summary")}
          />
          <FieldError fieldId="summary" message={errors.summary?.message} />
        </div>
      </fieldset>

      {/* ---- Link and CTAs ----------------------------------------------- */}
      <fieldset className="space-y-5 border-t border-border pt-6">
        <legend className="text-sm font-semibold tracking-tight">
          Link and buttons
        </legend>

        <div className="space-y-1.5">
          <Label htmlFor="externalUrl">Destination link</Label>
          {/*
            Never a dangling idref. aria-describedby naming an element that does
            not exist can take the id that DOES resolve down with it, so the
            host hint below would go silent exactly when the field is fine.
          */}
          <Input
            id="externalUrl"
            type="url"
            inputMode="url"
            placeholder="https://homes.example.com"
            aria-invalid={errors.externalUrl ? true : undefined}
            aria-describedby={
              errors.externalUrl
                ? "externalUrl-host externalUrl-error"
                : "externalUrl-host"
            }
            {...register("externalUrl")}
          />
          {/*
            The allowed host, shown next to the field.
            The check itself is server-side and is not repeated here - this line
            exists so the operator finds out before saving, instead of guessing
            at "must link to x, not y" after the fact.
          */}
          <p id="externalUrl-host" className="text-xs text-muted-foreground">
            {requiredHost
              ? `Must be an https link to ${requiredHost} (or www.${requiredHost}). Any other host is rejected on save.`
              : "Pick a destination above and the one host it may link to shows here."}
          </p>
          <FieldError
            fieldId="externalUrl"
            message={errors.externalUrl?.message}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="primaryCtaLabel">Primary button label</Label>
            <Input
              id="primaryCtaLabel"
              placeholder="Visit Example Homes"
              aria-invalid={errors.primaryCtaLabel ? true : undefined}
              aria-describedby={
                errors.primaryCtaLabel ? "primaryCtaLabel-error" : undefined
              }
              {...register("primaryCtaLabel")}
            />
            <FieldError
              fieldId="primaryCtaLabel"
              message={errors.primaryCtaLabel?.message}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="secondaryCtaEnabled">Second button</Label>
            <label className="flex h-10 items-center gap-2 text-sm">
              <input
                id="secondaryCtaEnabled"
                type="checkbox"
                className="h-4 w-4"
                {...register("secondaryCtaEnabled")}
              />
              Offer the &ldquo;Ask Alex&rdquo; intake on this card
            </label>
          </div>
        </div>
      </fieldset>

      {/* ---- Price and evidence ------------------------------------------ */}
      <fieldset className="space-y-5 border-t border-border pt-6">
        <legend className="text-sm font-semibold tracking-tight">
          Price and evidence
        </legend>

        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Leave the price blank and this whole group is ignored. Put a figure in
          it and two things become required: the words that qualify the number,
          and a note saying where you got it. The number then shows publicly
          only while your tick below stands and the good-through date has not
          passed. An expired or unconfirmed price does not break the card - it
          just stops printing the number.
        </p>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="priceLabel">Price label (optional)</Label>
            <Input
              id="priceLabel"
              placeholder="From $412,000 USD"
              aria-invalid={errors.priceLabel ? true : undefined}
              aria-describedby={
                errors.priceLabel ? "priceLabel-error" : undefined
              }
              {...register("priceLabel")}
            />
            <FieldError
              fieldId="priceLabel"
              message={errors.priceLabel?.message}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="priceValidThrough">Good through (optional)</Label>
            <Input
              id="priceValidThrough"
              type="date"
              aria-invalid={errors.priceValidThrough ? true : undefined}
              aria-describedby={
                errors.priceValidThrough
                  ? "priceValidThrough-error"
                  : "priceValidThrough-note"
              }
              {...register("priceValidThrough")}
            />
            <p
              id="priceValidThrough-note"
              className="text-xs text-muted-foreground"
            >
              After this date the number stops showing publicly on its own.
            </p>
            <FieldError
              fieldId="priceValidThrough"
              message={errors.priceValidThrough?.message}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="priceQualification">
            Qualifying words {hasPrice ? "(required)" : "(optional)"}
          </Label>
          <Textarea
            id="priceQualification"
            rows={3}
            placeholder="Starting price for the smallest unit, before taxes and closing costs. Subject to change and availability."
            aria-invalid={errors.priceQualification ? true : undefined}
            aria-describedby={
              errors.priceQualification
                ? "priceQualification-error"
                : "priceQualification-note"
            }
            {...register("priceQualification")}
          />
          <p
            id="priceQualification-note"
            className="text-xs text-muted-foreground"
          >
            Shown publicly, right next to the figure.
          </p>
          <FieldError
            fieldId="priceQualification"
            message={errors.priceQualification?.message}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="priceSourceNote">
            Where the number came from {hasPrice ? "(required)" : "(optional)"}
          </Label>
          <Textarea
            id="priceSourceNote"
            rows={3}
            placeholder="Price sheet emailed by the sales office, 2026-08-14. Saved in the shared drive."
            aria-invalid={errors.priceSourceNote ? true : undefined}
            aria-describedby={
              errors.priceSourceNote
                ? "priceSourceNote-error"
                : "priceSourceNote-note"
            }
            {...register("priceSourceNote")}
          />
          <p id="priceSourceNote-note" className="text-xs text-muted-foreground">
            Admin only. Never rendered on the public site.
          </p>
          <FieldError
            fieldId="priceSourceNote"
            message={errors.priceSourceNote?.message}
          />
        </div>

        <div className="space-y-1.5">
          {/*
            A TICK BOX, and nothing else.
            The confirming person and the moment are stamped server-side from
            the session. There is deliberately no "confirmed by" and no date
            input here: a confirmation attributed to somebody who did not make
            it is worse than no confirmation, because it passes the audit a
            blank field would have failed.
          */}
          <label className="flex items-start gap-2 text-sm">
            <input
              id="priceConfirmed"
              type="checkbox"
              className="mt-1 h-4 w-4"
              aria-invalid={errors.priceConfirmed ? true : undefined}
              aria-describedby={
                errors.priceConfirmed
                  ? "priceConfirmed-error"
                  : "priceConfirmed-record"
              }
              {...register("priceConfirmed")}
            />
            <span>
              I checked this figure against the source above and it is correct
              today.
            </span>
          </label>
          {entry?.priceConfirmedAt && entry.priceConfirmedBy ? (
            <p id="priceConfirmed-record" className="text-xs text-muted-foreground">
              Confirmed by {entry.priceConfirmedBy} on{" "}
              {isoDay(entry.priceConfirmedAt)}. Re-saving an unchanged price
              keeps that record; changing the price wording takes a fresh one in
              your name.
            </p>
          ) : (
            <p id="priceConfirmed-record" className="text-xs text-muted-foreground">
              Not confirmed yet. Your sign-in and the moment you save get
              recorded automatically.
            </p>
          )}
          <FieldError
            fieldId="priceConfirmed"
            message={errors.priceConfirmed?.message}
          />
        </div>
      </fieldset>

      {/* ---- Media -------------------------------------------------------- */}
      <fieldset className="space-y-5 border-t border-border pt-6">
        <legend className="text-sm font-semibold tracking-tight">Media</legend>

        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          An image cannot exist here without both a description and a rights
          note. The description is what a visitor using a screen reader gets
          instead of the picture; the rights note is how we show we were allowed
          to publish somebody else&rsquo;s photo. Leave the image key blank and
          neither is asked for.
        </p>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="imageKey">Image key (optional)</Label>
            <Input
              id="imageKey"
              placeholder="network/partner-homes-hero"
              aria-invalid={errors.imageKey ? true : undefined}
              aria-describedby={
                errors.imageKey ? "imageKey-error" : "imageKey-note"
              }
              {...register("imageKey")}
            />
            <p id="imageKey-note" className="text-xs text-muted-foreground">
              The key of an image already uploaded under Photos.
            </p>
            <FieldError fieldId="imageKey" message={errors.imageKey?.message} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="imageAlt">
              Image description {hasImage ? "(required)" : "(optional)"}
            </Label>
            <Input
              id="imageAlt"
              placeholder="Cleared building lots along a new gravel road at dusk"
              aria-invalid={errors.imageAlt ? true : undefined}
              aria-describedby={errors.imageAlt ? "imageAlt-error" : undefined}
              {...register("imageAlt")}
            />
            <FieldError fieldId="imageAlt" message={errors.imageAlt?.message} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="mediaRightsNote">
            Rights note {hasImage ? "(required)" : "(optional)"}
          </Label>
          <Textarea
            id="mediaRightsNote"
            rows={3}
            placeholder="Supplied by the developer for marketing use, email 2026-08-14. No attribution required."
            aria-invalid={errors.mediaRightsNote ? true : undefined}
            aria-describedby={
              errors.mediaRightsNote
                ? "mediaRightsNote-error"
                : "mediaRightsNote-note"
            }
            {...register("mediaRightsNote")}
          />
          <p
            id="mediaRightsNote-note"
            className="text-xs text-muted-foreground"
          >
            Admin only. Never rendered on the public site.
          </p>
          <FieldError
            fieldId="mediaRightsNote"
            message={errors.mediaRightsNote?.message}
          />
        </div>
      </fieldset>

      {/* ---- Publication -------------------------------------------------- */}
      <fieldset className="space-y-5 border-t border-border pt-6">
        <legend className="text-sm font-semibold tracking-tight">
          Publication
        </legend>

        <div className="space-y-1.5">
          <Label htmlFor="disclosure">Destination disclosure (optional)</Label>
          <Textarea
            id="disclosure"
            rows={3}
            placeholder="Anything specific to this destination that has to be said with the card."
            aria-invalid={errors.disclosure ? true : undefined}
            aria-describedby={
              errors.disclosure ? "disclosure-error" : "disclosure-note"
            }
            {...register("disclosure")}
          />
          <p id="disclosure-note" className="text-xs text-muted-foreground">
            Shown with the card, not hidden behind a link. The site-wide network
            disclosure is separate and always shows.
          </p>
          <FieldError
            fieldId="disclosure"
            message={errors.disclosure?.message}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="displayOrder">Display order</Label>
            <Input
              id="displayOrder"
              type="number"
              min={0}
              max={9999}
              step={1}
              aria-invalid={errors.displayOrder ? true : undefined}
              aria-describedby={
                errors.displayOrder ? "displayOrder-error" : "displayOrder-note"
              }
              {...register("displayOrder", { valueAsNumber: true })}
            />
            <p id="displayOrder-note" className="text-xs text-muted-foreground">
              Lower shows first.
            </p>
            <FieldError
              fieldId="displayOrder"
              message={errors.displayOrder?.message}
            />
          </div>

          <div className="space-y-3">
            <label className="flex items-start gap-2 text-sm">
              <input
                id="featured"
                type="checkbox"
                className="mt-1 h-4 w-4"
                aria-invalid={errors.featured ? true : undefined}
                aria-describedby={
                  errors.featured ? "featured-note featured-error" : "featured-note"
                }
                {...register("featured")}
              />
              <span>Featured (the one large card)</span>
            </label>
            <p id="featured-note" className="text-xs text-muted-foreground">
              Only one published entry can be the featured one. If another one
              already is, saving tells you so and you unfeature that one first.
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input
                id="published"
                type="checkbox"
                className="mt-1 h-4 w-4"
                aria-invalid={errors.published ? true : undefined}
                aria-describedby={
                  errors.published ? "published-error" : undefined
                }
                {...register("published")}
              />
              <span>Published (shows on the site)</span>
            </label>
            <FieldError
              fieldId="featured"
              message={errors.featured?.message}
            />
            <FieldError
              fieldId="published"
              message={errors.published?.message}
            />
          </div>
        </div>
      </fieldset>

      {formError ? (
        <p
          role="alert"
          className="rounded-md border border-brand-red bg-brand-red/5 px-3 py-2 text-sm text-brand-red"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting ? "Saving..." : entry ? "Save changes" : "Add entry"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => router.push("/admin/network")}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
