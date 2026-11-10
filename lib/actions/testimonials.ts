"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { testimonials } from "@/lib/db/schema/content";
import {
  testimonialInputSchema,
  type TestimonialInput,
} from "@/lib/validators/testimonial";

export type TestimonialActionResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

/** Normalize optional text fields: trim "" -> null for the DB. */
function clean(input: TestimonialInput) {
  return {
    author: input.author,
    role: input.role?.trim() || null,
    location: input.location?.trim() || null,
    rating: input.rating ?? null,
    quote: input.quote,
    projectSlug: input.projectSlug?.trim() || null,
    published: input.published,
    sortOrder: input.sortOrder,
  };
}

function revalidate() {
  revalidatePath("/");
  revalidatePath("/admin/testimonials");
}

function parse(input: unknown): TestimonialActionResult | TestimonialInput {
  const parsed = testimonialInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]?.toString() ?? "_form";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
  }
  return parsed.data;
}

export async function createTestimonial(
  input: TestimonialInput,
): Promise<TestimonialActionResult> {
  await requireSession();
  const parsed = parse(input);
  if ("ok" in parsed) return parsed;

  try {
    const [row] = await db
      .insert(testimonials)
      .values(clean(parsed))
      .returning({ id: testimonials.id });
    revalidate();
    return { ok: true, id: row!.id };
  } catch (err) {
    console.error("createTestimonial failed", err);
    return { ok: false, error: "Couldn't save. Try again." };
  }
}

export async function updateTestimonial(
  id: string,
  input: TestimonialInput,
): Promise<TestimonialActionResult> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) {
    return { ok: false, error: "Invalid id." };
  }
  const parsed = parse(input);
  if ("ok" in parsed) return parsed;

  try {
    await db
      .update(testimonials)
      .set({ ...clean(parsed), updatedAt: new Date() })
      .where(eq(testimonials.id, id));
    revalidate();
    return { ok: true, id };
  } catch (err) {
    console.error("updateTestimonial failed", err);
    return { ok: false, error: "Couldn't update. Try again." };
  }
}

export async function deleteTestimonial(
  id: string,
): Promise<{ ok: boolean }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  try {
    await db.delete(testimonials).where(eq(testimonials.id, id));
    revalidate();
    return { ok: true };
  } catch (err) {
    console.error("deleteTestimonial failed", err);
    return { ok: false };
  }
}

export async function setTestimonialPublished(
  id: string,
  published: boolean,
): Promise<{ ok: boolean }> {
  await requireSession();
  if (!z.string().uuid().safeParse(id).success) return { ok: false };
  try {
    await db
      .update(testimonials)
      .set({ published, updatedAt: new Date() })
      .where(eq(testimonials.id, id));
    revalidate();
    return { ok: true };
  } catch (err) {
    console.error("setTestimonialPublished failed", err);
    return { ok: false };
  }
}
