import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Acme Advisory",
    short_name: "Solutions",
    description:
      "Anytown construction consulting and owner-side project oversight support. Hourly, flat rate, plus expenses.",
    start_url: "/",
    display: "minimal-ui",
    background_color: "#0B0B0D",
    theme_color: "#D4AF37",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
