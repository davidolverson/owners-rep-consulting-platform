import Link from "next/link";
import { Plus } from "lucide-react";

import { NetworkAdminControls } from "@/components/network/network-admin-controls";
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
import {
  isNetworkKey,
  NETWORK_DISPLAY_NAMES,
  NETWORK_HOSTS,
} from "@/lib/network";
import { listNetworkEntries } from "@/lib/queries/network";

/**
 * This page reads the database, so it must never be prerendered.
 *
 * DATABASE_URL is unreachable during the docker build and the query layer
 * returns [] by design rather than failing the build. A prerendered read bakes
 * that empty result into the image permanently, and "no entries" looks exactly
 * like a migration that never ran - a defect nobody reproduces because the page
 * is not broken, it is just frozen.
 */
export const dynamic = "force-dynamic";

export const metadata = { title: "Network" };

/** The host a row will actually send people to, for the operator to eyeball. */
function destinationHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "not a URL";
  }
}

/** The locked display name when the key is one we still recognise. */
function keyLabel(key: string): string {
  return isNetworkKey(key) ? NETWORK_DISPLAY_NAMES[key] : key;
}

/**
 * Whether the stored host is the one this key is allowed to use.
 *
 * The write path already enforces it, so a mismatch here means the row predates
 * the rule or the allowlist moved in code. Flagging it beats a green row that
 * silently stopped matching.
 */
function hostMatchesKey(key: string, url: string): boolean {
  if (!isNetworkKey(key)) return false;
  const expected = NETWORK_HOSTS[key];
  const host = destinationHost(url).toLowerCase();
  return host === expected || host === `www.${expected}`;
}

export default async function NetworkAdminPage() {
  const rows = await listNetworkEntries();
  const liveCount = rows.filter((r) => r.published).length;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Network</h1>
          <p className="text-sm text-muted-foreground">
            The connected network: curated doorways to other businesses, not our
            own inventory. Every word here is a public statement about somebody
            else, so nothing shows on the site until it is published.{" "}
            {rows.length} total, {liveCount} live.
          </p>
        </div>
        <Button asChild variant="primary">
          <Link href="/admin/network/new">
            <Plus className="h-4 w-4" /> New entry
          </Link>
        </Button>
      </div>

      {rows.length === 0 ? (
        /*
          An HONEST empty state, not an empty table.
          An empty table says "there are zero entries" with the same confidence
          whether the seed ran or the migration never landed. This says what is
          supposed to be here and how it gets here, so an operator staring at a
          blank Network tab can tell the two apart.
        */
        <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
          <p className="font-medium">No network entries yet.</p>
          <div className="mx-auto mt-2 max-w-xl space-y-2 text-sm text-muted-foreground">
            <p>
              The five destinations are seeded as DRAFTS by{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                scripts/seed-network.ts
              </code>
              . If this list is empty on a fresh environment, that script has
              not been run against this database yet.
            </p>
            <p>
              Nothing here appears publicly until you publish it. A seeded draft
              is not a live claim about anyone.
            </p>
          </div>
          <div className="mt-4">
            <Button asChild variant="primary" size="sm">
              <Link href="/admin/network/new">
                <Plus className="h-4 w-4" /> Add one by hand
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Desktop: one row per entry. */}
          <div className="hidden rounded-lg border border-border bg-card lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-14">Order</TableHead>
                  <TableHead>Entry</TableHead>
                  <TableHead>Relationship</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Price</TableHead>
                  <TableHead>Image</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Manage</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const host = destinationHost(r.externalUrl);
                  const hostOk = hostMatchesKey(r.key, r.externalUrl);
                  const confirmed = !!r.priceConfirmedAt && !!r.priceConfirmedBy;
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {r.displayOrder}
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <p className="font-medium">{r.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {keyLabel(r.key)}
                          </p>
                          <code className="text-[11px] text-muted-foreground">
                            {r.key}
                          </code>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[16rem] text-sm text-foreground/90">
                        {r.relationshipLabel}
                      </TableCell>
                      <TableCell>
                        <span className="text-xs">{host}</span>
                        {!hostOk ? (
                          <div className="mt-1">
                            <Badge variant="destructive">
                              Not the allowed host
                            </Badge>
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        {r.priceLabel ? (
                          <div className="space-y-1">
                            <p className="text-xs">{r.priceLabel}</p>
                            {confirmed ? (
                              <Badge variant="success">Confirmed</Badge>
                            ) : (
                              <Badge variant="warning">Unconfirmed</Badge>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            No price
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <span className="text-xs text-muted-foreground">
                          {r.imageKey ? "Set" : "None"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {r.published ? (
                            <Badge variant="success">Live</Badge>
                          ) : (
                            <Badge variant="muted">Draft</Badge>
                          )}
                          {r.featured ? (
                            <Badge variant="default">Featured</Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end">
                          <NetworkAdminControls
                            id={r.id}
                            title={r.title}
                            published={r.published}
                            featured={r.featured}
                            displayOrder={r.displayOrder}
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile: the same facts, stacked. */}
          <ul className="space-y-3 lg:hidden">
            {rows.map((r) => {
              const host = destinationHost(r.externalUrl);
              const hostOk = hostMatchesKey(r.key, r.externalUrl);
              const confirmed = !!r.priceConfirmedAt && !!r.priceConfirmedBy;
              return (
                <li
                  key={r.id}
                  className="space-y-3 rounded-lg border border-border bg-card p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium">{r.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {keyLabel(r.key)} · order {r.displayOrder}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {r.published ? (
                        <Badge variant="success">Live</Badge>
                      ) : (
                        <Badge variant="muted">Draft</Badge>
                      )}
                      {r.featured ? (
                        <Badge variant="default">Featured</Badge>
                      ) : null}
                    </div>
                  </div>

                  <p className="text-sm text-foreground/90">
                    {r.relationshipLabel}
                  </p>

                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Destination</dt>
                      <dd>
                        {host}
                        {!hostOk ? (
                          <span className="ml-1">
                            <Badge variant="destructive">
                              Not the allowed host
                            </Badge>
                          </span>
                        ) : null}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Image</dt>
                      <dd>{r.imageKey ? "Set" : "None"}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-muted-foreground">Price</dt>
                      <dd className="flex flex-wrap items-center gap-2">
                        {r.priceLabel ? (
                          <>
                            <span>{r.priceLabel}</span>
                            {confirmed ? (
                              <Badge variant="success">Confirmed</Badge>
                            ) : (
                              <Badge variant="warning">Unconfirmed</Badge>
                            )}
                          </>
                        ) : (
                          <span>No price</span>
                        )}
                      </dd>
                    </div>
                  </dl>

                  <NetworkAdminControls
                    id={r.id}
                    title={r.title}
                    published={r.published}
                    featured={r.featured}
                    displayOrder={r.displayOrder}
                  />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
