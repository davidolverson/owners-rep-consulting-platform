"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  deleteDraftInvoice,
  duplicateInvoice,
  emailInvoice,
  issueInvoice,
  markInvoiceSent,
  revokePublicToken,
  rotatePublicToken,
  voidInvoice,
} from "@/lib/actions/invoices";
import type { InvoiceStatus } from "@/lib/invoicing/status";

import { FormError } from "./form-utils";

/**
 * Every action available on one invoice, and none that the invoice's state
 * doesn't allow. A greyed-out button with no explanation is how an admin
 * screen teaches nobody anything, so each refusal says what to do instead.
 */
export function InvoiceActions({
  id,
  status,
  hasLink,
  publicUrl,
  clientEmail,
  lineCount,
}: {
  id: string;
  status: InvoiceStatus;
  hasLink: boolean;
  publicUrl: string | null;
  clientEmail: string | null;
  lineCount: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(fn: () => Promise<{ ok: boolean; error?: string }>, done?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await fn();
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "That didn't work.");
      return;
    }
    if (done) setNotice(done);
    router.refresh();
  }

  async function onIssue() {
    if (
      !window.confirm(
        "Issue this invoice? It gets its number, its due date and a link for the client, and its figures are locked from then on.",
      )
    ) {
      return;
    }
    await run(() => issueInvoice(id), "Issued.");
  }

  async function onEmail() {
    if (!window.confirm(`Email this invoice to ${clientEmail}?`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await emailInvoice(id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // ok:true now means DELIVERED. A send that failed comes back ok:false with
    // a sentence that says so, and nothing was recorded against the invoice.
    setNotice(`Sent to ${result.to}.`);
    router.refresh();
  }

  async function onCopyLink() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setNotice("Link copied.");
      setError(null);
    } catch {
      setError("Couldn't reach the clipboard. Select the link below and copy it.");
    }
  }

  async function onVoid() {
    const reason = window.prompt(
      "Voiding keeps the number on the record and switches the client's link off. Why is it being voided?",
    );
    if (reason === null) return;
    await run(() => voidInvoice(id, reason), "Voided.");
  }

  async function onDuplicate() {
    setBusy(true);
    setError(null);
    const result = await duplicateInvoice(id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`/admin/invoices/${result.id}`);
    router.refresh();
  }

  async function onDelete() {
    if (
      !window.confirm(
        "Delete this draft? Every hour and receipt on it goes back to unbilled.",
      )
    ) {
      return;
    }
    setBusy(true);
    const result = await deleteDraftInvoice(id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Couldn't delete that draft.");
      return;
    }
    router.push("/admin/invoices");
    router.refresh();
  }

  const isDraft = status === "draft";
  const isVoid = status === "void";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {isDraft ? (
          <Button
            variant="primary"
            size="sm"
            onClick={onIssue}
            disabled={busy || lineCount === 0}
          >
            Issue invoice
          </Button>
        ) : null}

        {!isDraft && !isVoid ? (
          <>
            <Button
              variant="primary"
              size="sm"
              onClick={onEmail}
              disabled={busy || !hasLink || !clientEmail}
            >
              Email to client
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onCopyLink}
              disabled={busy || !publicUrl}
            >
              Copy link
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => run(() => markInvoiceSent(id), "Marked as sent.")}
              disabled={busy}
            >
              Mark sent
            </Button>
          </>
        ) : null}

        <Button variant="ghost" size="sm" onClick={onDuplicate} disabled={busy}>
          Duplicate
        </Button>

        {isDraft ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            disabled={busy}
            className="text-brand-red hover:text-brand-red"
          >
            Delete draft
          </Button>
        ) : null}

        {!isDraft && !isVoid ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onVoid}
            disabled={busy}
            className="text-brand-red hover:text-brand-red"
          >
            Void
          </Button>
        ) : null}
      </div>

      {!isDraft && !isVoid ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              run(
                () => rotatePublicToken(id),
                "New link made. The old one no longer opens.",
              )
            }
            disabled={busy}
          >
            {hasLink ? "Replace link" : "Make a new link"}
          </Button>
          {hasLink ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                run(() => revokePublicToken(id), "Link switched off.")
              }
              disabled={busy}
            >
              Switch link off
            </Button>
          ) : null}
        </div>
      ) : null}

      {isDraft && lineCount === 0 ? (
        <p className="text-sm text-muted-foreground">
          Add at least one line below before you can issue this.
        </p>
      ) : null}
      {!isDraft && !isVoid && !clientEmail ? (
        <p className="text-sm text-muted-foreground">
          This client has no email address on file, so there is nobody to send
          it to. Add one on the client, or copy the link and send it yourself.
        </p>
      ) : null}

      <FormError message={error} />
      {notice ? (
        <p role="status" className="text-sm text-brand-blue">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
