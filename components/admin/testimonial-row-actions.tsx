"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  deleteTestimonial,
  setTestimonialPublished,
} from "@/lib/actions/testimonials";

export function TestimonialRowActions({
  id,
  published,
}: {
  id: string;
  published: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    await setTestimonialPublished(id, !published);
    setBusy(false);
    router.refresh();
  }

  async function remove() {
    if (!window.confirm("Delete this testimonial? This can't be undone.")) return;
    setBusy(true);
    await deleteTestimonial(id);
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild variant="outline" size="sm">
        <Link href={`/admin/testimonials/${id}`}>Edit</Link>
      </Button>
      <Button variant="ghost" size="sm" onClick={toggle} disabled={busy}>
        {published ? "Hide" : "Publish"}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={remove}
        disabled={busy}
        className="text-brand-red hover:text-brand-red"
      >
        Delete
      </Button>
    </div>
  );
}
