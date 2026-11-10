"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createTestimonial,
  updateTestimonial,
} from "@/lib/actions/testimonials";
import type { TestimonialInput } from "@/lib/validators/testimonial";

type Existing = {
  id: string;
  author: string;
  role: string | null;
  location: string | null;
  rating: number | null;
  quote: string;
  projectSlug: string | null;
  published: boolean;
  sortOrder: number;
};

const inputCls =
  "w-full rounded-md border border-border bg-card px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-brand-blue";

export function TestimonialForm({ existing }: { existing?: Existing }) {
  const router = useRouter();
  const [author, setAuthor] = useState(existing?.author ?? "");
  const [role, setRole] = useState(existing?.role ?? "");
  const [location, setLocation] = useState(existing?.location ?? "");
  const [rating, setRating] = useState<string>(
    existing?.rating ? String(existing.rating) : "",
  );
  const [quote, setQuote] = useState(existing?.quote ?? "");
  const [published, setPublished] = useState(existing?.published ?? true);
  const [sortOrder, setSortOrder] = useState<string>(
    String(existing?.sortOrder ?? 0),
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});

    const payload: TestimonialInput = {
      author,
      role: role || undefined,
      location: location || undefined,
      rating: rating ? Number(rating) : null,
      quote,
      published,
      sortOrder: Number(sortOrder) || 0,
    };

    const result = existing
      ? await updateTestimonial(existing.id, payload)
      : await createTestimonial(payload);

    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      return;
    }
    router.push("/admin/testimonials");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="author">Name</Label>
          <Input
            id="author"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="Jane D."
          />
          {fieldErrors.author ? (
            <p className="text-xs text-brand-red">{fieldErrors.author[0]}</p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="role">Role (optional)</Label>
          <Input
            id="role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Homeowner · or Realtor, Example Realty"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="location">Location (optional)</Label>
          <Input
            id="location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Midtown, Anytown"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rating">Star rating (optional)</Label>
          <select
            id="rating"
            value={rating}
            onChange={(e) => setRating(e.target.value)}
            className={inputCls}
          >
            <option value="">No rating</option>
            <option value="5">★★★★★ (5)</option>
            <option value="4">★★★★ (4)</option>
            <option value="3">★★★ (3)</option>
            <option value="2">★★ (2)</option>
            <option value="1">★ (1)</option>
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="quote">Quote</Label>
        <Textarea
          id="quote"
          rows={4}
          value={quote}
          onChange={(e) => setQuote(e.target.value)}
          placeholder="What the client said, in their words."
        />
        {fieldErrors.quote ? (
          <p className="text-xs text-brand-red">{fieldErrors.quote[0]}</p>
        ) : null}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="sortOrder">Sort order</Label>
          <Input
            id="sortOrder"
            type="number"
            min={0}
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Lower shows first.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="published">Visibility</Label>
          <label className="flex h-10 items-center gap-2 text-sm">
            <input
              id="published"
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
              className="h-4 w-4"
            />
            Published (shows on the site)
          </label>
        </div>
      </div>

      {error ? (
        <p className="rounded-md border border-brand-red bg-brand-red/5 px-3 py-2 text-sm text-brand-red">
          {error}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : existing ? "Save changes" : "Add testimonial"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => router.push("/admin/testimonials")}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
