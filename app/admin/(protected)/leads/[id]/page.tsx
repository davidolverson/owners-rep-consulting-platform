import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import {
  LeadStatusBadge,
  NetworkLeadStatusBadge,
  leadStatusLabels,
} from "@/components/leads/lead-status-badge";
import { ConsultingStatusForm } from "@/components/leads/consulting-status-form";
import { LeadStatusForm } from "@/components/leads/lead-status-form";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  formatLeadSource,
  hasPhoneConsent,
  isConsultingLead,
  leadBusinessLine,
  phoneConsentLabel,
} from "@/lib/leads-display";
import { isNetworkKey, NETWORK_DISPLAY_NAMES } from "@/lib/network";
import {
  NETWORK_LEAD_STATUSES,
  networkStatusLabel,
} from "@/lib/network-lead-status";
import { getLead, getLeadAttachments } from "@/lib/queries/leads";
import { networkRequestTypeLabels } from "@/lib/validators/network";
import { serviceLabels } from "@/lib/validators/lead";
import {
  budgetLabels,
  clientRoleLabels,
  consultingEngagementLabels,
  projectValueBandLabels,
  timelineLabels,
} from "@/lib/validators/lead";

export const dynamic = "force-dynamic";

/**
 * The network line's words for the shared status column, as a full map so the
 * select can label a value it does not offer. See lib/network-lead-status.ts.
 */
const networkFormLabels = Object.fromEntries(
  (Object.keys(leadStatusLabels) as (keyof typeof leadStatusLabels)[]).map(
    (s) => [s, networkStatusLabel(s, leadStatusLabels)],
  ),
) as typeof leadStatusLabels;

const longDateFmt = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "long",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { id } = await params;
  const lead = await getLead(id);
  return {
    title: lead ? `${lead.fullName} · Lead` : "Lead",
  };
}

export default async function LeadDetailPage({ params }: { params: Params }) {
  const { id } = await params;
  const lead = await getLead(id);
  if (!lead) notFound();

  const attachments = await getLeadAttachments(id);
  const line = leadBusinessLine(lead.leadKind);
  const consulting = line === "consulting";
  const network = line === "network";
  /**
   * ⛔ Service, Location and Budget are SENTINELS on a network row.
   *
   * They are NOT NULL columns written for a construction job, filled with
   * fixed placeholders because a network enquiry was never asked any of the
   * three (NETWORK_LEAD_SENTINELS). This page is where Alex decides what to
   * do about a person, so printing a service, a place and a budget nobody gave
   * would be three invented facts on the screen he decides from.
   */
  const showsConstructionFields = !network;
  const destinationName =
    lead.networkInterestKey && isNetworkKey(lead.networkInterestKey)
      ? NETWORK_DISPLAY_NAMES[lead.networkInterestKey]
      : lead.networkInterestKey;

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/leads">
            <ArrowLeft className="h-4 w-4" /> All leads
          </Link>
        </Button>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {lead.fullName}
          </h1>
          <p className="text-sm text-muted-foreground">
            Received {longDateFmt.format(lead.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Which business line. Shown for the two lines that are not the
              default: a "Remodel" badge on every legacy row is noise, not
              information. */}
          {consulting ? <Badge variant="default">Consulting</Badge> : null}
          {network ? <Badge variant="default">Network</Badge> : null}
          {network ? (
            <NetworkLeadStatusBadge status={lead.status} />
          ) : (
            <LeadStatusBadge status={lead.status} />
          )}
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>
              {consulting ? "Engagement" : network ? "Enquiry" : "Project"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {consulting ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Who they are">
                  {lead.clientRole ? clientRoleLabels[lead.clientRole] : "Not given"}
                </Field>
                <Field label="What they need">
                  {lead.consultingEngagement
                    ? consultingEngagementLabels[lead.consultingEngagement]
                    : "Not given"}
                </Field>
              </div>
            ) : null}
            {network ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Destination">
                  {destinationName ?? "Not given"}
                </Field>
                <Field label="Asking for">
                  {lead.networkRequestType
                    ? networkRequestTypeLabels[lead.networkRequestType]
                    : "Not given"}
                </Field>
              </div>
            ) : null}
            {showsConstructionFields ? (
              <>
                <Field label="Service">{serviceLabels[lead.serviceType]}</Field>
                <Field label="Location">{lead.projectLocation}</Field>
              </>
            ) : null}
            <Field label="Details">
              <p className="whitespace-pre-wrap text-sm">
                {lead.projectDetails}
              </p>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              {consulting ? (
                <Field label="Project value">
                  {lead.projectValueBand
                    ? projectValueBandLabels[lead.projectValueBand]
                    : "Not given"}
                </Field>
              ) : network ? null : (
                <Field label="Budget">
                  {budgetLabels[lead.estimatedBudget]}
                </Field>
              )}
              <Field label="Timeline">
                {timelineLabels[lead.preferredTimeline]}
              </Field>
            </div>
            {consulting ? (
              <p className="text-xs text-muted-foreground">
                Consulting is billed hourly, so this form asks how big the
                project is instead of asking for a budget.
              </p>
            ) : null}
            {network ? (
              <p className="text-xs text-muted-foreground">
                A network enquiry is about a connected destination, not a
                Acme Advisory project. It is not asked for a service,
                a site, or a budget, so none is shown here.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Contact</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="Email">
              <a
                href={`mailto:${lead.email}`}
                className="inline-block py-1.5 sm:py-0 text-brand-blue hover:underline break-all"
              >
                {lead.email}
              </a>
            </Field>
            <Field label="Phone">
              <a
                href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`}
                className="inline-block py-1.5 sm:py-0 text-brand-blue hover:underline"
              >
                {lead.phone}
              </a>
              {/* TCPA. Shown next to the number, never as a footnote —
                  whoever reads this page is about to dial or text it. */}
              <PhoneConsentLine lead={lead} />
            </Field>

            <Field label="Source">{formatLeadSource(lead.source)}</Field>

            <div className="border-t border-border pt-4">
              {/*
                A consulting lead gets the consulting lifecycle; a remodel lead
                keeps the legacy pipeline it was recorded under. One screen, two
                vocabularies, because the rows genuinely mean different things.
              */}
              {consulting ? (
                <ConsultingStatusForm lead={lead} />
              ) : network ? (
                <LeadStatusForm
                  lead={lead}
                  options={[...NETWORK_LEAD_STATUSES]}
                  labels={networkFormLabels}
                  label="Enquiry status"
                />
              ) : (
                <LeadStatusForm lead={lead} />
              )}
            </div>
          </CardContent>
        </Card>

        {attachments.length > 0 ? (
          <Card className="md:col-span-3">
            <CardHeader>
              <CardTitle>
                Site photos ({attachments.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {attachments.map((a) => (
                  <a
                    key={a.id}
                    href={`/admin/leads/${id}/attachments/${a.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="group block overflow-hidden rounded-md border border-border bg-muted"
                    title={`${a.filename} · ${formatBytes(a.byteSize)}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/admin/leads/${id}/attachments/${a.id}`}
                      alt={a.filename}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[4/3] w-full object-cover transition-transform group-hover:scale-[1.02]"
                    />
                  </a>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Uploaded by the customer at intake. Click to open full size.
              </p>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </main>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const consentDateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

/**
 * Which position this number is in. Consent attaches to the number, so a row
 * whose phone was corrected after the tick reads as call-only again — see
 * hasPhoneConsent.
 */
function PhoneConsentLine({
  lead,
}: {
  lead: { phone: string; consentAt: Date | null; consentPhone: string | null };
}) {
  const consented = hasPhoneConsent(lead);
  return (
    <p
      className={`mt-1 text-[11px] font-medium uppercase tracking-wide ${
        consented ? "text-brand-blue" : "text-brand-red"
      }`}
    >
      {phoneConsentLabel(lead)}
      {consented && lead.consentAt
        ? ` · ${consentDateFmt.format(lead.consentAt)}`
        : null}
    </p>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="text-sm text-foreground">{children}</div>
    </div>
  );
}
