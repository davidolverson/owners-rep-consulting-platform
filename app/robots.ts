import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // `/i/` is the tokenized client invoice link and `/b/` the tokenized
        // booking link. robots.txt is advisory only - both pages also export
        // robots: { index: false } - but a disallow keeps a well-behaved
        // crawler from ever requesting a token in the first place.
        disallow: ["/admin", "/admin/", "/api", "/i", "/i/", "/b", "/b/"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
