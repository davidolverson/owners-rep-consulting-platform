import { z } from "zod";

export const testimonialInputSchema = z.object({
  author: z
    .string()
    .trim()
    .min(2, "Add the person's name.")
    .max(120, "That name is too long."),
  role: z.string().trim().max(120).optional(),
  location: z.string().trim().max(120).optional(),
  rating: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .optional(),
  quote: z
    .string()
    .trim()
    .min(10, "The quote is too short.")
    .max(2000, "Please trim the quote under 2,000 characters."),
  projectSlug: z.string().trim().max(120).optional(),
  published: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(9999).default(0),
});

export type TestimonialInput = z.infer<typeof testimonialInputSchema>;
