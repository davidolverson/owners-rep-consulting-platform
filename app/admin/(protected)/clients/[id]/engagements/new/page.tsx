import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { EngagementForm } from "@/components/invoicing/engagement-form";
import { Button } from "@/components/ui/button";
import { getClient } from "@/lib/queries/clients";
import { readPublishedRate } from "@/lib/queries/settings";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Add engagement",
};

type Params = Promise<{ id: string }>;

export default async function NewEngagementPage({ params }: { params: Params }) {
  const { id } = await params;
  /*
   * DEGRADED-003 (REVIEW-NOTE). This used to call
   * getHourlyRateCents(), which is readPublishedRate().rate.cents with the
   * confidence signal thrown away - so a DEGRADED reading (settings row
   * missing, or the audit-history read failing) silently seeded this form with
   * the coded default as though somebody had approved it.
   *
   * lib/queries/settings.ts says exactly this in its own words: "Displaying a
   * degraded-mode rate is deliberate: a marketing page showing a price beats a
   * marketing page that 500s. Creating a priced ENGAGEMENT from one is not."
   * This screen creates a priced engagement. It is the caller that comment was
   * written for, and it was the one caller not honouring it.
   *
   * Unconfirmed now means NO PREFILL rather than a wrong prefill. The form
   * already accepts null and renders an empty rate field, so Alex types the
   * number he means instead of accepting one the system could not stand behind.
   */
  const [client, rate] = await Promise.all([getClient(id), readPublishedRate()]);
  if (!client) notFound();
  const defaultRateCents = rate.isConfirmed ? rate.rate.cents : null;

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href={`/admin/clients/${id}`}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back to{" "}
            {client.displayName}
          </Link>
        </Button>
      </div>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Add engagement</h1>
        <p className="text-sm text-muted-foreground">
          An engagement is one named piece of work. Its name prints on the
          invoice, and its rate is what your logged hours are priced at.
        </p>
      </div>

      {!rate.isConfirmed ? (
        <div
          role="alert"
          className="border border-[var(--error)] px-4 py-3 text-sm"
        >
          <p className="font-medium">The published rate could not be confirmed.</p>
          <p className="mt-1 text-muted-foreground">
            We could not verify what rate is currently approved
            {rate.source === "unavailable"
              ? " because the settings could not be read"
              : rate.source === "inconsistent"
                ? " because the live value is missing and only the change history remains"
                : " because the change history could not be read"}
            , so this form is not pre-filling one. Enter the rate you mean for
            this engagement - it is saved on the engagement and is what your
            logged hours will price at.
          </p>
        </div>
      ) : null}

      <EngagementForm
        clientId={id}
        clientName={client.displayName}
        defaultRateCents={defaultRateCents}
      />
    </main>
  );
}
