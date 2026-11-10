import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { EngagementForm } from "@/components/invoicing/engagement-form";
import { Button } from "@/components/ui/button";
import { getEngagementForClient } from "@/lib/queries/engagements";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string; engagementId: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  // SEC-003: same ownership predicate as the page body, not a second rule.
  const { id, engagementId } = await params;
  const found = await getEngagementForClient(id, engagementId);
  return { title: found ? `Edit ${found.engagement.title}` : "Edit engagement" };
}

export default async function EditEngagementPage({
  params,
}: {
  params: Params;
}) {
  const { id, engagementId } = await params;
  const found = await getEngagementForClient(id, engagementId);
  if (!found) notFound();

  const { engagement, client } = found;

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href={`/admin/clients/${id}/engagements/${engagementId}`}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back to{" "}
            {engagement.title}
          </Link>
        </Button>
      </div>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Edit {engagement.title}
        </h1>
      </div>

      <EngagementForm
        clientId={id}
        clientName={client.displayName}
        existing={{
          id: engagement.id,
          title: engagement.title,
          code: engagement.code,
          description: engagement.description,
          hourlyRateCents: engagement.hourlyRateCents,
          expenseMarkupBps: engagement.expenseMarkupBps,
          defaultTermsNetDays: engagement.defaultTermsNetDays,
          status: engagement.status,
          startDate: engagement.startDate,
          endDate: engagement.endDate,
        }}
      />
    </main>
  );
}
