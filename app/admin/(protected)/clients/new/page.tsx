import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { ClientForm } from "@/components/invoicing/client-form";
import { Button } from "@/components/ui/button";

export const metadata = {
  title: "Add client",
};

export default function NewClientPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/clients">
            <ArrowLeft className="h-4 w-4" aria-hidden /> All clients
          </Link>
        </Button>
      </div>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Add client</h1>
        <p className="text-sm text-muted-foreground">
          Only the name and the billing contact are needed to start. The address
          can wait until you actually send an invoice.
        </p>
      </div>

      <ClientForm />
    </main>
  );
}
