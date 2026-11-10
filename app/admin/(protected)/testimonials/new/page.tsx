import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { TestimonialForm } from "@/components/admin/testimonial-form";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Add testimonial" };

export default function NewTestimonialPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/testimonials">
            <ArrowLeft className="h-4 w-4" /> Testimonials
          </Link>
        </Button>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">Add testimonial</h1>
      <TestimonialForm />
    </main>
  );
}
