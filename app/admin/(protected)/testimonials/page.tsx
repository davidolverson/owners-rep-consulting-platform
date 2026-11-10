import Link from "next/link";
import { Plus } from "lucide-react";

import { TestimonialRowActions } from "@/components/admin/testimonial-row-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listTestimonials } from "@/lib/queries/testimonials";

export const dynamic = "force-dynamic";

export const metadata = { title: "Testimonials" };

export default async function TestimonialsAdminPage() {
  const rows = await listTestimonials();
  const liveCount = rows.filter((r) => r.published).length;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Testimonials</h1>
          <p className="text-sm text-muted-foreground">
            Add real client and agent reviews. Published ones show on the
            homepage and power the star ratings in Google. {rows.length} total,
            {" "}
            {liveCount} live.
          </p>
        </div>
        <Button asChild variant="primary">
          <Link href="/admin/testimonials/new">
            <Plus className="h-4 w-4" /> Add testimonial
          </Link>
        </Button>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-12 text-center">
          <p className="font-medium">No testimonials yet.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add your first real client quote and it goes live on the homepage.
            Until then, the homepage testimonials section stays hidden (no fake
            reviews).
          </p>
          <div className="mt-4">
            <Button asChild variant="primary" size="sm">
              <Link href="/admin/testimonials/new">
                <Plus className="h-4 w-4" /> Add the first one
              </Link>
            </Button>
          </div>
        </div>
      ) : (
        <ul className="space-y-3">
          {rows.map((t) => (
            <li
              key={t.id}
              className="rounded-lg border border-border bg-card p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-medium">{t.author}</p>
                    {t.rating ? (
                      <span className="text-xs text-brand-red">
                        {"★".repeat(t.rating)}
                      </span>
                    ) : null}
                    {t.published ? (
                      <Badge variant="muted">Live</Badge>
                    ) : (
                      <Badge variant="muted">Hidden</Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {[t.role, t.location].filter(Boolean).join(" · ") || "—"}
                  </p>
                  <p className="mt-2 text-sm text-foreground/90 line-clamp-2">
                    &ldquo;{t.quote}&rdquo;
                  </p>
                </div>
                <TestimonialRowActions id={t.id} published={t.published} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
