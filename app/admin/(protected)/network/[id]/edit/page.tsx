import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { NetworkEntryForm } from "@/components/network/network-entry-form";
import { Button } from "@/components/ui/button";
import { getNetworkEntry } from "@/lib/queries/network";

/**
 * This page reads the database, so it must never be prerendered.
 *
 * DATABASE_URL is unreachable during the docker build and getNetworkEntry
 * returns null rather than failing, so a prerendered read would bake a
 * permanent notFound() into the image for every id - an editor that 404s on
 * rows that exist, which looks exactly like a missing migration.
 */
export const dynamic = "force-dynamic";

export const metadata = { title: "Edit network entry" };

type Params = Promise<{ id: string }>;

export default async function EditNetworkEntryPage({
  params,
}: {
  params: Params;
}) {
  const { id } = await params;
  const entry = await getNetworkEntry(id);
  if (!entry) notFound();

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/network">
            <ArrowLeft className="h-4 w-4" /> Network
          </Link>
        </Button>
      </div>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Edit {entry.title}
        </h1>
        <p className="text-sm text-muted-foreground">
          {entry.published
            ? "This entry is live. Changes reach the site as soon as you save."
            : "This entry is a draft. Nothing you save here is public until you tick Published."}
        </p>
      </div>
      <NetworkEntryForm entry={entry} />
    </main>
  );
}
