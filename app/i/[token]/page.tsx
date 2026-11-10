import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { after } from "next/server";

import InvoiceDocument from "@/components/invoicing/invoice-document";
import { PrintButton } from "@/components/invoicing/print-button";
import { recordInvoiceView } from "@/lib/actions/invoices";
import { formatCents } from "@/lib/invoicing/money";
import { getInvoiceByPublicToken, INVOICE_UNAVAILABLE } from "@/lib/queries/invoices";
import { checkRate } from "@/lib/rate-limit";

/**
 * The client-facing invoice. The ONLY unauthenticated surface in this app that
 * reads client data.
 *
 * WHY force-dynamic IS NOT OPTIONAL
 * DATABASE_URL is unreachable during the Docker build on this project. Anything
 * statically prerendered that reads the database renders as if the database
 * were empty - and lib/queries/invoices.ts catches defensively and returns null
 * by design, so the failure is SILENT: the page would be baked as a permanent
 * 404 and would never recover at runtime. A paying client would get nothing.
 */
export const dynamic = "force-dynamic";

/**
 * noindex + nofollow + no-referrer. robots.txt is advisory and only covers
 * crawlers that read it; this meta tag is what actually keeps the document out
 * of an index, and no-referrer stops the token leaking to `payUrl`'s host in a
 * Referer header when the client clicks through to pay.
 *
 * The title is deliberately generic. A browser tab, a screen-share or a shared
 * screenshot should not announce a client's name or an amount.
 */
export const metadata: Metadata = {
  title: "Invoice",
  description: "Invoice from Acme Advisory.",
  referrer: "no-referrer",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
  // Explicit nulls, not omissions: the root layout sets openGraph and twitter
  // cards, and an omitted key INHERITS the parent's. A client's invoice must
  // not carry a share card.
  openGraph: null,
  twitter: null,
};

type Params = Promise<{ token: string }>;

async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export default async function PublicInvoicePage({
  params,
}: {
  params: Params;
}) {
  const { token } = await params;

  // Cheap shield against a probe loop. `getInvoiceByPublicToken` already
  // shape-gates before touching the database, so this only bounds the cost of
  // WELL-FORMED guesses. The ceiling is deliberately far above anything a real
  // recipient does - a client reloading their own invoice sixty times in five
  // minutes is not a scenario worth optimising for.
  const { allowed } = checkRate(`invoice-view:${await clientIp()}`, {
    max: 60,
    windowMs: 300_000,
  });
  if (!allowed) notFound();

  const invoice = await getInvoiceByPublicToken(token);

  /*
   * DEGRADE-002. "Database down" used to be in the list below, and it did not
   * belong there. The uniform-404 property is "a prober cannot tell whether
   * THIS token exists"; a read failure is identical for every token, valid or
   * not, so separating it leaks nothing - while collapsing it told a client
   * holding a good link that their invoice does not exist.
   *
   * Tested BEFORE the falsy check, because the sentinel is truthy but
   * `if (!invoice)` ordering is exactly the kind of thing that gets reordered
   * later.
   */
  if (invoice === INVOICE_UNAVAILABLE) return <InvoiceTemporarilyUnavailable />;

  // ONE response for every remaining failure mode: malformed token, unknown
  // token, revoked token, draft, void. A 403 would tell a prober that this
  // particular value used to exist, which leaks that a client relationship
  // exists. `getInvoiceByPublicToken` already refuses anything that is not
  // issued / partially paid / paid, so a draft can never appear here even if a
  // token were somehow minted early.
  if (!invoice) notFound();

  // Telemetry, after the response is on its way. It must never delay, and can
  // never break, a client's view of their own invoice.
  after(async () => {
    await recordInvoiceView(token);
  });

  return (
    <div className="min-h-screen bg-background py-6 print:py-0 sm:py-10">
      {/* Chrome. Excluded from print by `no-print`. */}
      <div className="no-print mx-auto mb-6 flex w-full max-w-[900px] flex-wrap items-center justify-between gap-4 px-5 sm:px-8">
        <div className="mono-label-xs flex min-w-0 flex-1 items-center gap-4">
          <span>Invoice {invoice.number}</span>
          <span className={invoice.overdue ? "text-brand-red" : undefined}>
            {invoice.balanceDueCents <= 0
              ? "PAID"
              : `DUE ${formatCents(invoice.balanceDueCents)}`}
          </span>
        </div>
        <PrintButton />
      </div>

      <InvoiceDocument invoice={invoice} />

      {/* Defence in depth for the print path. The stylesheet sets @page
          margin: 0 so no browser has a margin box to stamp this page's address
          into, but the reader can switch headers and footers back on by hand,
          and the file they would then save carries a live link to this page. */}
      <p className="no-print mx-auto mt-6 w-full max-w-[900px] px-5 text-xs text-muted-foreground sm:px-8">
        This link is private. Anyone who has it can see this invoice, so please
        do not post it publicly, and leave &ldquo;Headers and footers&rdquo;
        switched off when you save a PDF so the link is not written into the
        file. Ask us to reissue the link if it has been forwarded by mistake.
      </p>
    </div>
  );
}

/**
 * The outage state for a client holding a valid link (DEGRADE-002).
 *
 * ⚠️ THIS RENDERS WITH A 200, NOT A 503, AND THAT IS A KNOWN LIMITATION.
 * An App Router page cannot set an arbitrary status code; `notFound()` gives
 * 404 and throwing gives 500. A 404 is the thing being fixed and a raw 500 is
 * an unstyled error page for someone who did nothing wrong. The harm here was
 * the MESSAGE - telling a client their invoice does not exist - so the message
 * is what is corrected. The page is already `noindex, nofollow`, so a 200 costs
 * nothing in crawling terms.
 *
 * No invoice number, no client name, nothing token-derived: we could not read
 * the record, so we know nothing about it and must not imply otherwise.
 */
function InvoiceTemporarilyUnavailable() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-6 py-16">
      <div className="space-y-5 border border-border-strong p-8">
        <p className="mono-label-xs text-muted-foreground">
          INVOICE TEMPORARILY UNAVAILABLE
        </p>
        <h1 className="font-display text-3xl">We cannot load this right now.</h1>
        <p className="text-muted-foreground">
          Your link is fine. Something on our end is not, so we cannot show the
          invoice at the moment. Please try again shortly - and if it keeps
          happening, reply to the email this link arrived on and we will send
          the figures another way.
        </p>
      </div>
    </main>
  );
}
