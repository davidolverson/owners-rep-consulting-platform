import Link from "next/link";
import { Plus } from "lucide-react";

import { ClientRowActions } from "@/components/invoicing/client-row-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listClients } from "@/lib/queries/clients";

/**
 * Reads the database, so it must be dynamic. DATABASE_URL is unreachable during
 * the Docker build on this project: anything prerendered that reads the DB
 * renders as if the database were empty and ships that way, permanently.
 */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Clients",
};

type SearchParams = Promise<{ q?: string; archived?: string }>;

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { q: rawQ, archived } = await searchParams;
  const q = rawQ?.trim() || undefined;
  const includeArchived = archived === "1";

  const rows = await listClients({ search: q, includeArchived });

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Clients</h1>
          <p className="text-sm text-muted-foreground">
            The people you invoice. {rows.length}{" "}
            {rows.length === 1 ? "client" : "clients"} shown.
          </p>
        </div>
        <Button asChild variant="primary">
          <Link href="/admin/clients/new">
            <Plus className="h-4 w-4" aria-hidden /> Add client
          </Link>
        </Button>
      </div>

      <form
        action="/admin/clients"
        method="get"
        className="flex flex-wrap items-center gap-2"
      >
        {includeArchived ? (
          <input type="hidden" name="archived" value="1" />
        ) : null}
        <input
          type="search"
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search name, company, or email…"
          aria-label="Search clients"
          className="h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base placeholder:text-muted-foreground focus:border-brand-blue focus:outline-none sm:w-80 sm:text-sm"
        />
        <button
          type="submit"
          className="h-11 rounded-md border border-border bg-card px-4 text-sm hover:bg-foreground/[0.04]"
        >
          Search
        </button>
        <Link
          href={includeArchived ? "/admin/clients" : "/admin/clients?archived=1"}
          className="inline-flex h-11 items-center px-2 text-sm text-muted-foreground hover:text-foreground"
        >
          {includeArchived ? "Hide archived" : "Show archived"}
        </Link>
      </form>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
          <p className="font-medium">
            {q ? `No clients match "${q}".` : "No clients yet."}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {q
              ? "Try a different name, company, or email fragment."
              : "A client is whoever the invoice is addressed to. Add one, then give them an engagement to log time against."}
          </p>
          {!q ? (
            <div className="mt-4">
              <Button asChild variant="primary">
                <Link href="/admin/clients/new">Add your first client</Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {/* Mobile: card list (below md) */}
          <ul className="space-y-3 md:hidden">
            {rows.map((client) => (
              <li
                key={client.id}
                className="rounded-lg border border-border bg-card p-4"
              >
                <Link
                  href={`/admin/clients/${client.id}`}
                  className="block active:bg-foreground/[0.03]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{client.displayName}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {client.contactName}
                        {client.companyName ? ` · ${client.companyName}` : ""}
                      </p>
                    </div>
                    {client.archived ? (
                      <Badge variant="muted">Archived</Badge>
                    ) : null}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {[client.city, client.state].filter(Boolean).join(", ") ||
                      "No billing address yet"}
                  </p>
                </Link>
                <div className="mt-3">
                  <ClientRowActions id={client.id} archived={client.archived} />
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop: table (md+) */}
          <div className="hidden rounded-lg border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Client</TableHead>
                  <TableHead>Billing contact</TableHead>
                  <TableHead className="hidden lg:table-cell">Email</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((client) => (
                  <TableRow key={client.id}>
                    <TableCell>
                      <Link
                        href={`/admin/clients/${client.id}`}
                        className="block font-medium hover:text-brand-blue"
                      >
                        {client.displayName}
                      </Link>
                      {client.companyName ? (
                        <span className="block text-xs text-muted-foreground">
                          {client.companyName}
                        </span>
                      ) : null}
                      {client.archived ? (
                        <Badge variant="muted" className="mt-1">
                          Archived
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm">{client.contactName}</TableCell>
                    <TableCell className="hidden text-sm lg:table-cell">
                      {client.email ?? (
                        <span className="text-muted-foreground">None</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {client.streetLine1 ? (
                        [client.city, client.state].filter(Boolean).join(", ")
                      ) : (
                        <span className="text-muted-foreground">
                          Needed before invoicing
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <ClientRowActions
                        id={client.id}
                        archived={client.archived}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </main>
  );
}
