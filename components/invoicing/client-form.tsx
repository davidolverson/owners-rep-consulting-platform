"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { PhoneConsent } from "@/components/leads/phone-consent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createClient, updateClient } from "@/lib/actions/clients";

import {
  blockNativeSubmit,
  FieldError,
  FormError,
  FormNote,
  describedBy,
} from "./form-utils";

export type ClientFormValues = {
  id: string;
  displayName: string;
  contactName: string;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  consentAt: Date | null;
  consentPhone: string | null;
  streetLine1: string | null;
  streetLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string;
  notes: string | null;
  archived: boolean;
};

/**
 * Create / edit a consulting client.
 *
 * The address block is optional here on purpose: Alex creates a client the
 * moment a call ends, often before he has the address. The requirement lands at
 * the ISSUE boundary instead, where an invoice with half a bill-to block is
 * refused with a named field.
 */
export function ClientForm({ existing }: { existing?: ClientFormValues }) {
  const router = useRouter();

  const [displayName, setDisplayName] = useState(existing?.displayName ?? "");
  const [contactName, setContactName] = useState(existing?.contactName ?? "");
  const [companyName, setCompanyName] = useState(existing?.companyName ?? "");
  const [email, setEmail] = useState(existing?.email ?? "");
  const [phone, setPhone] = useState(existing?.phone ?? "");
  // The stored record is evidence that consent was given for THIS number.
  const [phoneConsent, setPhoneConsent] = useState(
    Boolean(
      existing?.consentAt && existing.consentPhone === (existing.phone ?? ""),
    ),
  );
  const [streetLine1, setStreetLine1] = useState(existing?.streetLine1 ?? "");
  const [streetLine2, setStreetLine2] = useState(existing?.streetLine2 ?? "");
  const [city, setCity] = useState(existing?.city ?? "");
  const [state, setState] = useState(existing?.state ?? "");
  const [postalCode, setPostalCode] = useState(existing?.postalCode ?? "");
  const [country, setCountry] = useState(existing?.country ?? "United States");
  const [notes, setNotes] = useState(existing?.notes ?? "");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});

    const payload = {
      displayName,
      contactName,
      companyName,
      email,
      phone,
      phoneConsent,
      streetLine1,
      streetLine2,
      city,
      state,
      postalCode,
      country,
      notes,
      archived: existing?.archived ?? false,
    };

    const result = existing
      ? await updateClient(existing.id, payload)
      : await createClient(payload);

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      return;
    }
    router.push(`/admin/clients/${result.id}`);
    router.refresh();
  }

  return (
    <form
      action={blockNativeSubmit}
      onSubmit={onSubmit}
      className="space-y-6"
      noValidate
    >
      <section className="space-y-5">
        <h2 className="text-sm font-semibold tracking-tight">Who they are</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="displayName">Short name</Label>
            <Input
              id="displayName"
              aria-describedby={describedBy("displayName-note", fieldErrors.displayName && "displayName-error")}
              aria-invalid={fieldErrors.displayName ? true : undefined}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Riverside Holdings"
              autoComplete="off"
            />
            <FormNote id="displayName-note">Only you see this. It labels them in your lists.</FormNote>
            <FieldError id="displayName-error" messages={fieldErrors.displayName} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contactName">Billing contact</Label>
            <Input
              id="contactName"
              aria-describedby={describedBy(fieldErrors.contactName && "contactName-error")}
              aria-invalid={fieldErrors.contactName ? true : undefined}
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="The name the invoice is addressed to"
              autoComplete="off"
            />
            <FieldError id="contactName-error" messages={fieldErrors.contactName} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="companyName">Company (optional)</Label>
            <Input
              id="companyName"
              aria-describedby={describedBy(fieldErrors.companyName && "companyName-error")}
              aria-invalid={fieldErrors.companyName ? true : undefined}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              autoComplete="off"
            />
            <FieldError id="companyName-error" messages={fieldErrors.companyName} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Email (optional)</Label>
            <Input
              id="email"
              aria-describedby={describedBy("email-note", fieldErrors.email && "email-error")}
              aria-invalid={fieldErrors.email ? true : undefined}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="off"
            />
            <FormNote id="email-note">Needed to email them an invoice.</FormNote>
            <FieldError id="email-error" messages={fieldErrors.email} />
          </div>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5 sm:max-w-xs">
            <Label htmlFor="phone">Phone (optional)</Label>
            <Input
              id="phone"
              aria-describedby={describedBy(fieldErrors.phone && "phone-error")}
              aria-invalid={fieldErrors.phone ? true : undefined}
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="off"
            />
            <FieldError id="phone-error" messages={fieldErrors.phone} />
          </div>
          {/* TCPA. A phone field on a new form always carries this control, and
              the timestamp is generated on the server against this exact
              number. Without a tick the number is call-only. */}
          <PhoneConsent
            phone={phone}
            checked={phoneConsent}
            onChange={setPhoneConsent}
            id="clientPhoneConsent"
            describedById="clientPhoneConsent-note"
          />
          <FormNote id="clientPhoneConsent-note">
            Leave this unticked unless they said yes. An unticked number is
            call-only, which is fine - invoices go out by email.
          </FormNote>
        </div>
      </section>

      <section className="space-y-5 border-t border-border pt-6">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">
            Billing address
          </h2>
          <p className="text-sm text-muted-foreground">
            This prints in the &ldquo;Bill to&rdquo; block. You can fill it in
            later, but an invoice can&apos;t be issued without it.
          </p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="streetLine1">Street</Label>
            <Input
              id="streetLine1"
              aria-describedby={describedBy(fieldErrors.streetLine1 && "streetLine1-error")}
              aria-invalid={fieldErrors.streetLine1 ? true : undefined}
              value={streetLine1}
              onChange={(e) => setStreetLine1(e.target.value)}
              autoComplete="off"
            />
            <FieldError id="streetLine1-error" messages={fieldErrors.streetLine1} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="streetLine2">Suite / unit (optional)</Label>
            <Input
              id="streetLine2"
              value={streetLine2}
              onChange={(e) => setStreetLine2(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="city">City</Label>
            <Input
              id="city"
              aria-describedby={describedBy(fieldErrors.city && "city-error")}
              aria-invalid={fieldErrors.city ? true : undefined}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              autoComplete="off"
            />
            <FieldError id="city-error" messages={fieldErrors.city} />
          </div>
          <div className="grid grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <Label htmlFor="state">State</Label>
              <Input
                id="state"
                aria-describedby={describedBy(fieldErrors.state && "state-error")}
                aria-invalid={fieldErrors.state ? true : undefined}
                value={state}
                onChange={(e) => setState(e.target.value)}
                autoComplete="off"
              />
              <FieldError id="state-error" messages={fieldErrors.state} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="postalCode">ZIP</Label>
              <Input
                id="postalCode"
                aria-describedby={describedBy(fieldErrors.postalCode && "postalCode-error")}
                aria-invalid={fieldErrors.postalCode ? true : undefined}
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                autoComplete="off"
              />
              <FieldError id="postalCode-error" messages={fieldErrors.postalCode} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="country">Country</Label>
            <Input
              id="country"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              autoComplete="off"
            />
          </div>
        </div>
      </section>

      <section className="space-y-1.5 border-t border-border pt-6">
        <Label htmlFor="notes">Private notes (optional)</Label>
        <Textarea
          id="notes"
          aria-describedby="notes-note"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Anything you want to remember about this client."
        />
        <FormNote id="notes-note">
          Never printed and never sent. The client cannot see this.
        </FormNote>
      </section>

      <FormError message={error} />

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : existing ? "Save changes" : "Add client"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() =>
            router.push(existing ? `/admin/clients/${existing.id}` : "/admin/clients")
          }
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
