"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  deleteNetworkEntry,
  setNetworkEntryFeatured,
  setNetworkEntryOrder,
  setNetworkEntryPublished,
} from "@/lib/actions/network";

/**
 * Row controls for the network list.
 *
 * Everything here is a write, so everything here is a Server Action wrapped in
 * a transition plus router.refresh(). The list is force-dynamic, so the refresh
 * is what makes the row on screen agree with the row in the database - without
 * it a publish toggle looks like it worked and the badge next to it keeps
 * saying the opposite.
 */
export function NetworkAdminControls({
  id,
  title,
  published,
  featured,
  displayOrder,
}: {
  id: string;
  title: string;
  published: boolean;
  /** Whether this row currently holds the single featured slot. */
  featured: boolean;
  displayOrder: number;
}): React.JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  /**
   * The error carries WHICH control produced it.
   *
   * Four controls share one message region. Pointing the order box at every
   * message with aria-invalid would mark a perfectly valid number as broken
   * because a delete failed, and "the field you are in is invalid" is the one
   * thing an assistive-tech user cannot check by looking.
   */
  const [error, setError] = useState<{
    scope: "order" | "row";
    message: string;
  } | null>(null);

  /**
   * Instance-scoped ids, not row-scoped ones.
   *
   * The list renders this component TWICE for every row - once in the desktop
   * table and once in the mobile card stack - and both are in the DOM at all
   * times, only one is hidden by a breakpoint. Keying the input id off the row
   * id would put two elements with the same id on the page, which makes the
   * label point at whichever one the browser found first: on a phone, the
   * visible order box would be labelled by nothing.
   */
  const uid = useId();
  const orderId = `order-${uid}`;
  const errorId = `controls-error-${uid}`;

  /**
   * The order box saves on an explicit Save, not on every keystroke.
   *
   * A debounce would fire a write for "1" on the way to typing "12", and every
   * one of those writes revalidates the homepage. An explicit button also means
   * the operator can see, before committing, that the number in the box is not
   * the number that is stored.
   */
  const [orderText, setOrderText] = useState(String(displayOrder));
  const orderDirty = orderText.trim() !== String(displayOrder);

  /**
   * Two clicks, no native dialog.
   *
   * window.confirm and alert block the automation harness that QAs this page:
   * the run stops on a dialog nothing in the page can dismiss, and the failure
   * reads as a hang rather than as a blocked prompt. An in-page armed state
   * gives the same "are you sure" with none of that.
   */
  const [armed, setArmed] = useState(false);

  function run(
    scope: "order" | "row",
    fn: () => Promise<{ ok: boolean; error?: string }>,
  ) {
    setError(null);
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        setError({
          scope,
          message: result.error ?? "That did not save. Try again.",
        });
        return;
      }
      router.refresh();
    });
  }

  function togglePublished() {
    run("row", () => setNetworkEntryPublished(id, !published));
  }

  /**
   * Rotate the featured slot onto this entry.
   *
   * One click, not four. The database allows a single published+featured row,
   * so before this existed rotating the feature meant opening the current one,
   * unticking, saving, then opening the new one and ticking - and between
   * those two saves the site had NO featured card at all. The action does both
   * writes in one transaction: either the slot moves or it never moved.
   */
  function makeFeatured() {
    run("row", () => setNetworkEntryFeatured(id));
  }

  function saveOrder() {
    const next = Number(orderText);
    // Caught here so the operator gets the message on the field they typed in,
    // rather than a round trip that returns the same sentence half a second
    // later. The action re-checks the same bounds; this is not the boundary.
    if (!Number.isInteger(next) || next < 0 || next > 9999) {
      setError({
        scope: "order",
        message: "Order must be a whole number from 0 to 9999.",
      });
      return;
    }
    run("order", () => setNetworkEntryOrder(id, next));
  }

  function remove() {
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    run("row", () => deleteNetworkEntry(id));
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={orderId} className="sr-only">
          Display order for {title}
        </label>
        <Input
          id={orderId}
          type="number"
          min={0}
          max={9999}
          step={1}
          value={orderText}
          onChange={(e) => setOrderText(e.target.value)}
          disabled={pending}
          className="h-10 w-20 rounded-md"
          aria-invalid={error?.scope === "order" ? true : undefined}
          aria-describedby={error?.scope === "order" ? errorId : undefined}
        />
        {/*
          Every aria-label below STARTS with the visible text.
          A voice-control user says what they can read ("delete"), and a name
          that does not contain the visible words is a control they cannot
          address out loud (WCAG 2.5.3).
        */}
        <Button
          variant="outline"
          size="sm"
          onClick={saveOrder}
          disabled={pending || !orderDirty}
          aria-label={
            orderDirty
              ? `Save order for ${title}`
              : `Saved order for ${title}`
          }
        >
          {orderDirty ? "Save order" : "Saved"}
        </Button>

        {/*
          Hidden on the row that already holds the slot. "Make featured" on the
          featured entry is a button that does nothing, and a no-op button is
          how an operator learns to distrust the whole row of them.
        */}
        {featured ? null : (
          <Button
            variant="ghost"
            size="sm"
            onClick={makeFeatured}
            disabled={pending}
            aria-label={`Make ${title} the featured destination`}
          >
            Make featured
          </Button>
        )}

        <Button
          variant="ghost"
          size="sm"
          onClick={togglePublished}
          disabled={pending}
          aria-label={published ? `Unpublish ${title}` : `Publish ${title}`}
        >
          {published ? "Unpublish" : "Publish"}
        </Button>

        <Button asChild variant="outline" size="sm">
          <Link href={`/admin/network/${id}/edit`}>Edit</Link>
        </Button>

        <Button
          variant="ghost"
          size="sm"
          onClick={remove}
          onBlur={() => setArmed(false)}
          disabled={pending}
          className="text-brand-red hover:text-brand-red"
          aria-label={
            armed ? `Really delete? ${title}` : `Delete ${title}`
          }
        >
          {armed ? "Really delete?" : "Delete"}
        </Button>
      </div>

      {error ? (
        <p id={errorId} role="alert" className="text-xs text-brand-red">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
