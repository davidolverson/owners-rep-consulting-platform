import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { ClientForm } from "@/components/invoicing/client-form";
import { Button } from "@/components/ui/button";
import { getClient } from "@/lib/queries/clients";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { id } = await params;
  const client = await getClient(id);
  return { title: client ? `Edit ${client.displayName}` : "Edit client" };
}

export default async function EditClientPage({ params }: { params: Params }) {
  const { id } = await params;
  const client = await getClient(id);
  if (!client) notFound();

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href={`/admin/clients/${id}`}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back to {client.displayName}
          </Link>
        </Button>
      </div>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Edit {client.displayName}
        </h1>
        <p className="text-sm text-muted-foreground">
          Changes here apply to invoices you issue from now on. Invoices already
          issued keep the address they were issued with.
        </p>
      </div>

      <ClientForm
        existing={{
          id: client.id,
          displayName: client.displayName,
          contactName: client.contactName,
          companyName: client.companyName,
          email: client.email,
          phone: client.phone,
          consentAt: client.consentAt,
          consentPhone: client.consentPhone,
          streetLine1: client.streetLine1,
          streetLine2: client.streetLine2,
          city: client.city,
          state: client.state,
          postalCode: client.postalCode,
          country: client.country,
          notes: client.notes,
          archived: client.archived,
        }}
      />
    </main>
  );
}
