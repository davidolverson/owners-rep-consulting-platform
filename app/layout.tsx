import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Geist_Mono, Instrument_Sans } from "next/font/google";

import { LocalBusinessJsonLd } from "@/components/brand/structured-data";
import { ThemeProvider } from "@/components/theme-provider";

import "./globals.css";

/**
 * ⛔ NO PRICE IN ROOT METADATA.
 *
 * These three descriptions used to quote the rate. Root metadata applies to
 * every route, so reading the live rate here would drag /terms, /privacy, the
 * sitemap and robots into a database round trip for a string none of them uses
 * - and leaving a constant here is how a stale price outlives every page that
 * was wired properly. Every route that genuinely states the rate sets its own
 * description from getPublishedRate(). tests/rate-wiring.test.ts holds this.
 */

/**
 * Typography (2026-08-14): drop Inter + Playfair — the default "AI consulting
 * site" pair. Cormorant Garamond for display (high-contrast editorial luxury);
 * Instrument Sans for UI/body (quiet, modern, not Inter). Geist Mono stays for
 * sheet stamps and nav labels.
 */
const instrumentSans = Instrument_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  display: "swap",
});

const cormorant = Cormorant_Garamond({
  variable: "--font-display",
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

const cormorantSerif = Cormorant_Garamond({
  variable: "--font-serif",
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  ),
  title: {
    default: "Acme Advisory — Anytown",
    template: "%s · Acme Advisory",
  },
  description:
    "Hourly construction consulting and owner-side project oversight support in Anytown. Flat hourly, plus expenses. First response inside one business day.",
  openGraph: {
    type: "website",
    locale: "en_US",
    title: "Acme Advisory — Anytown",
    description:
      "Hourly construction consulting and owner-side project oversight support in Anytown. Flat hourly, plus expenses.",
    images: [
      {
        url: "/img/og.jpg",
        width: 1200,
        height: 630,
        alt: "Acme Advisory — Anytown construction consulting",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Acme Advisory — Anytown",
    description:
      "Hourly construction consulting and owner-side project oversight support in Anytown. Flat hourly, plus expenses.",
    images: ["/img/og.jpg"],
  },
  robots: {
    index: true,
    follow: true,
  },
  appleWebApp: {
    title: "Solutions",
    capable: true,
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#8A6414" },
    { media: "(prefers-color-scheme: dark)", color: "#D4AF37" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${instrumentSans.variable} ${geistMono.variable} ${cormorant.variable} ${cormorantSerif.variable} h-full antialiased`}
    >
      <head>
        <LocalBusinessJsonLd />
      </head>
      <body className="min-h-full bg-background text-foreground flex flex-col">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
