import { asc, desc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { testimonials } from "@/lib/db/schema/content";

/**
 * Published testimonials for the homepage, owner-ordered. Defensive: returns []
 * if the table doesn't exist yet (deploy-before-migration) so the homepage
 * never white-screens.
 */
export async function getPublishedTestimonials() {
  try {
    return await db
      .select()
      .from(testimonials)
      .where(eq(testimonials.published, true))
      .orderBy(asc(testimonials.sortOrder), desc(testimonials.createdAt));
  } catch (err) {
    console.error("[getPublishedTestimonials] failed", err);
    return [];
  }
}

/** All testimonials for the admin (published + hidden). */
export async function listTestimonials() {
  try {
    return await db
      .select()
      .from(testimonials)
      .orderBy(asc(testimonials.sortOrder), desc(testimonials.createdAt));
  } catch (err) {
    console.error("[listTestimonials] failed", err);
    return [];
  }
}

export async function getTestimonial(id: string) {
  try {
    const [row] = await db
      .select()
      .from(testimonials)
      .where(eq(testimonials.id, id))
      .limit(1);
    return row ?? null;
  } catch (err) {
    console.error("[getTestimonial] failed", err);
    return null;
  }
}
