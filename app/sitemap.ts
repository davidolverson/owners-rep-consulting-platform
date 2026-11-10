import type { MetadataRoute } from "next";

import { consultingSlugs } from "@/lib/consulting";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const now = new Date();

  const core: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "monthly", priority: 1.0 },
    {
      url: `${base}/about`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    // Consulting: the practice this site leads with. `/consulting/inquiry` and
    // `/consulting/schedule` are the two conversion pages and both are
    // indexable; the /success confirmation is NOT here and is noindex. Neither
    // are the tokenized client pages at /i/[token] and /b/[token] - both are
    // disallowed in robots.ts.
    {
      url: `${base}/consulting`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.95,
    },
    {
      url: `${base}/consulting/schedule`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${base}/consulting/rates`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${base}/consulting/principles`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${base}/consulting/partners`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${base}/consulting/inquiry`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.85,
    },
    // Network: the hub and its written intake, following the same policy the
    // consulting block above already sets. `/network/inquiry` is listed because
    // `/consulting/inquiry` is - both are the written path to a conversation and
    // both are indexable. `/network/inquiry/success` is NOT here, for the same
    // reason `/consulting/inquiry/success` is not: a confirmation receipt is
    // noindex and has nothing a searcher can arrive at.
    {
      url: `${base}/network`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.85,
    },
    {
      url: `${base}/network/inquiry`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.7,
    },
    {
      url: `${base}/privacy`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${base}/terms`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];

  const consultingPages: MetadataRoute.Sitemap = consultingSlugs.map((slug) => ({
    url: `${base}/consulting/${slug}`,
    lastModified: now,
    changeFrequency: "monthly" as const,
    priority: 0.85,
  }));

  return [...core, ...consultingPages];
}
