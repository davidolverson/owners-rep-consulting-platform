"use client";

import { useEffect } from "react";

/**
 * Top-of-tree error boundary. Wraps the root layout itself, so it must
 * render its own <html> + <body>. Inlines all styling because the
 * regular CSS pipeline may have failed if we're rendering here.
 *
 * Obsidian Capital shell (2026-08-12): dark chrome + gold, not ivory paper.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[global error boundary]", error);
  }, [error]);

  return (
    <html lang="en">
      <head>
        <title>Something snapped · Acme Advisory</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          background: "#0B0B0D",
          color: "#EDEDED",
          fontFamily: "system-ui, -apple-system, sans-serif",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "32px",
        }}
      >
        <main style={{ maxWidth: "640px", width: "100%" }}>
          <div
            style={{
              fontFamily: "ui-monospace, monospace",
              fontSize: "11px",
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "#A0A0A0",
              borderBottom: "1px solid #1A1A1C",
              paddingBottom: "8px",
              marginBottom: "32px",
              display: "flex",
              alignItems: "center",
              gap: "12px",
            }}
          >
            <span>STATUS // 500</span>
            <span
              aria-hidden
              style={{ flex: 1, height: "1px", background: "#1A1A1C" }}
            />
            <span style={{ color: "#D4AF37" }}>SHELL FAILURE</span>
          </div>

          <h1
            style={{
              fontFamily: "Georgia, 'Times New Roman', serif",
              fontSize: "clamp(2rem, 8vw, 4.5rem)",
              lineHeight: 1.05,
              letterSpacing: "-0.01em",
              margin: 0,
            }}
          >
            Shell
            <br />
            <span style={{ color: "#D4AF37" }}>failure.</span>
          </h1>

          <p
            style={{
              marginTop: "24px",
              fontSize: "16px",
              lineHeight: 1.5,
              color: "#A0A0A0",
              maxWidth: "440px",
            }}
          >
            We hit a hard failure outside the normal rendering path. Reload to
            try again. If this persists, email{" "}
            <a
              href="mailto:hello@example.com"
              style={{ color: "#D4AF37", textDecoration: "underline" }}
            >
              hello@example.com
            </a>
            .
          </p>

          {error.digest ? (
            <p
              style={{
                marginTop: "16px",
                fontFamily: "ui-monospace, monospace",
                fontSize: "11px",
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "#A0A0A0",
              }}
            >
              REF // {error.digest.slice(0, 16)}
            </p>
          ) : null}

          <div
            style={{
              marginTop: "40px",
              display: "flex",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={() => reset()}
              style={{
                background: "#D4AF37",
                color: "#0B0B0D",
                border: "1px solid #D4AF37",
                padding: "12px 22px",
                fontFamily: "ui-monospace, monospace",
                fontSize: "12px",
                fontWeight: 500,
                letterSpacing: "0.12em",
                textTransform: "uppercase",
                cursor: "pointer",
                borderRadius: 0,
              }}
            >
              Reload
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              style={{
                background: "transparent",
                color: "#EDEDED",
                border: "1px solid #EDEDED",
                padding: "12px 22px",
                fontFamily: "ui-monospace, monospace",
                fontSize: "12px",
                fontWeight: 500,
                letterSpacing: "0.12em",
                textTransform: "uppercase",
                textDecoration: "none",
                borderRadius: 0,
                display: "inline-flex",
                alignItems: "center",
              }}
            >
              Back home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
