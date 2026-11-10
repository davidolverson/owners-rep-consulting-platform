import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { NetworkEntryForm } from "@/components/network/network-entry-form";
import { Button } from "@/components/ui/button";

/**
 * Dynamic like every other page under this segment.
 *
 * The protected admin layout above this page reads the session on every
 * request, and the editor it renders writes to the database. Prerendering
 * anything in this segment bakes a build-time view of state that only exists
 * per request - and DATABASE_URL is unreachable during the docker build, so
 * what gets baked is an empty one.
 */
export const dynamic = "force-dynamic";

export const metadata = { title: "New network entry" };

export default function NewNetworkEntryPage() {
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
          New network entry
        </h1>
        <p className="text-sm text-muted-foreground">
          This is a public statement about somebody else&rsquo;s business. It
          saves as a draft unless you tick Published at the bottom.
        </p>
      </div>
      <NetworkEntryForm />
    </main>
  );
}
