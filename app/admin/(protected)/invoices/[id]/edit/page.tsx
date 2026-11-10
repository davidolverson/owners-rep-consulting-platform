import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { InvoiceDraftForm } from "@/components/invoicing/invoice-draft-form";
import { Button } from "@/components/ui/button";
import { getInvoiceForAdmin } from "@/lib/queries/invoices";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { id } = await params;
  const found = await getInvoiceForAdmin(id);
  return {
    title: found ? `Edit ${found.invoice.number ?? "draft"}` : "Edit invoice",
  };
}

export default async function EditInvoicePage({ params }: { params: Params }) {
  const { id } = await params;
  const found = await getInvoiceForAdmin(id);
  if (!found) notFound();

  const { invoice, client } = found;

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href={`/admin/invoices/${id}`}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back to the invoice
          </Link>
        </Button>
      </div>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Edit {invoice.number ?? "draft"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {client.displayName}
        </p>
      </div>

      {invoice.status !== "draft" ? (
        <div className="rounded-lg border border-brand-red bg-brand-red/5 p-6">
          <p className="font-medium">This invoice has already been issued.</p>
          <p className="mt-1 text-sm">
            Its figures are locked, and that is deliberate: the client is
            holding a copy. To correct it, void it and issue a new one, or put a
            credit line on the next invoice.
          </p>
          <div className="mt-4">
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/invoices/${id}`}>Back to the invoice</Link>
            </Button>
          </div>
        </div>
      ) : (
        <InvoiceDraftForm
          clients={[
            {
              id: client.id,
              displayName: client.displayName,
              suggestedMarkupBps: invoice.markupBps,
              suggestedTermsNetDays: invoice.termsNetDays,
            },
          ]}
          existing={{
            id: invoice.id,
            clientId: invoice.clientId,
            title: invoice.title,
            termsNetDays: invoice.termsNetDays,
            markupBps: invoice.markupBps,
            notes: invoice.notes,
            internalNotes: invoice.internalNotes,
            payToName: invoice.payToName,
            payUrl: invoice.payUrl,
            paymentInstructions: invoice.paymentInstructions,
          }}
        />
      )}
    </main>
  );
}
