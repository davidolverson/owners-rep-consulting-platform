import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { TestimonialForm } from "@/components/admin/testimonial-form";
import { Button } from "@/components/ui/button";
import { getTestimonial } from "@/lib/queries/testimonials";

export const dynamic = "force-dynamic";

export const metadata = { title: "Edit testimonial" };

type Params = Promise<{ id: string }>;

export default async function EditTestimonialPage({
  params,
}: {
  params: Params;
}) {
  const { id } = await params;
  const t = await getTestimonial(id);
  if (!t) notFound();

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/testimonials">
            <ArrowLeft className="h-4 w-4" /> Testimonials
          </Link>
        </Button>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">Edit testimonial</h1>
      <TestimonialForm
        existing={{
          id: t.id,
          author: t.author,
          role: t.role,
          location: t.location,
          rating: t.rating,
          quote: t.quote,
          projectSlug: t.projectSlug,
          published: t.published,
          sortOrder: t.sortOrder,
        }}
      />
    </main>
  );
}
