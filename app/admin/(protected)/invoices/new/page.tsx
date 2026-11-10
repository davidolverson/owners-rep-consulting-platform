import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { InvoiceDraftForm } from "@/components/invoicing/invoice-draft-form";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_INVOICE_SUGGESTION,
  suggestInvoiceDefaults,
} from "@/lib/invoicing/settings";
import { listClients } from "@/lib/queries/clients";
import { listEngagements } from "@/lib/queries/engagements";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "New invoice",
};

type SearchParams = Promise<{ client?: string }>;

export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { client: defaultClientId } = await searchParams;
  // NOT `{ status: "active" }`. The final invoice of a job is raised after the
  // engagement is marked Completed, and its contracted markup has to come with
  // it - see suggestInvoiceDefaults, which drops only archived engagements.
  const [clients, engagements] = await Promise.all([
    listClients(),
    listEngagements(),
  ]);

  const suggestions = suggestInvoiceDefaults(engagements);

  const choices = clients.map((client) => {
    const suggestion = suggestions.get(client.id) ?? DEFAULT_INVOICE_SUGGESTION;
    return {
      id: client.id,
      displayName: client.displayName,
      suggestedMarkupBps: suggestion.markupBps,
      suggestedTermsNetDays: suggestion.netDays,
    };
  });

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/invoices">
            <ArrowLeft className="h-4 w-4" aria-hidden /> All invoices
          </Link>
        </Button>
      </div>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">New invoice</h1>
        <p className="text-sm text-muted-foreground">
          This makes a draft. Nothing gets a number, a due date, or a link until
          you issue it, and you pick the work it covers on the next screen.
        </p>
      </div>

      {choices.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
          <p className="font-medium">You need a client first.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            An invoice is addressed to somebody, so add them before starting
            one.
          </p>
          <div className="mt-4">
            <Button asChild variant="primary">
              <Link href="/admin/clients/new">Add a client</Link>
            </Button>
          </div>
        </div>
      ) : (
        <InvoiceDraftForm clients={choices} defaultClientId={defaultClientId} />
      )}
    </main>
  );
}
