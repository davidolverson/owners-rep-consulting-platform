import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { BreadcrumbJsonLd } from "@/components/brand/structured-data";
import { AtmosphereBand } from "@/components/marketing/atmosphere-band";
import { ConsultingCta } from "@/components/marketing/consulting-cta";
import { SheetHero } from "@/components/marketing/sheet-hero";
import {
  CONSULTING_INTAKE_HREF,
  consultingPrinciples,
} from "@/lib/consulting";
import { atmosphereBands, sheetGrounds } from "@/lib/marketing-imagery";

// Pure content page. No DB read, so no force-dynamic.

export const metadata: Metadata = {
  title: consultingPrinciples.metaTitle,
  description: consultingPrinciples.metaDescription,
  alternates: { canonical: "/consulting/principles" },
  openGraph: {
    title: `${consultingPrinciples.metaTitle} — Acme Advisory`,
    description: consultingPrinciples.metaDescription,
    images: [consultingPrinciples.ogImage],
  },
};

const onward = [
  { href: "/consulting/rates", label: "See what it costs" },
  {
    href: "/consulting/project-management",
    label: "See how an engagement runs",
  },
  { href: "/consulting", label: "Back to consulting" },
];

export default function ConsultingPrinciplesPage() {
  const sheet = consultingPrinciples;

  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Consulting", url: "/consulting" },
          { name: "Operating Principles", url: "/consulting/principles" },
        ]}
      />

      <SheetHero
        eyebrow={sheet.eyebrowRight}
        title={sheet.h1}
        accent={sheet.h1Accent}
        lede={sheet.lede}
        image={sheetGrounds.principles}
      />

      {/* The eight rules */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <ol className="border-t border-border-strong">
            {sheet.rules.slice(0, 4).map((rule) => (
              <li
                key={rule.n}
                className="service-row border-b border-border-strong"
              >
                <div className="grid items-start gap-y-2 px-4 py-8 sm:grid-cols-[auto_1fr] sm:gap-x-8 sm:px-6">
                  <span className="mono-label-xs text-brand-red">
                    {String(rule.n).padStart(2, "0")}
                  </span>
                  <div className="space-y-3">
                    <h2 className="font-display text-xl sm:text-2xl">
                      {rule.title}
                    </h2>
                    <p className="max-w-3xl text-muted-foreground">
                      {rule.body}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <AtmosphereBand
        image={atmosphereBands.principles.image}
        caption={atmosphereBands.principles.caption}
      />

      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <ol className="border-t border-border-strong">
            {sheet.rules.slice(4).map((rule) => (
              <li
                key={rule.n}
                className="service-row border-b border-border-strong"
              >
                <div className="grid items-start gap-y-2 px-4 py-8 sm:grid-cols-[auto_1fr] sm:gap-x-8 sm:px-6">
                  <span className="mono-label-xs text-brand-red">
                    {String(rule.n).padStart(2, "0")}
                  </span>
                  <div className="space-y-3">
                    <h2 className="font-display text-xl sm:text-2xl">
                      {rule.title}
                    </h2>
                    <p className="max-w-3xl text-muted-foreground">
                      {rule.body}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Closer */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <div className="border border-border-strong bg-surface p-6 sm:p-10">
            <span className="mono-label-xs text-muted-foreground">
              WHERE THESE CAME FROM
            </span>
            <p className="mt-4 max-w-3xl text-lg">{sheet.closer}</p>
          </div>

          <ul className="mt-12 border-t border-border-strong">
            {onward.map((link) => (
              <li key={link.href} className="border-b border-border">
                <Link
                  href={link.href}
                  className="mono-label flex items-center justify-between gap-4 py-4 hover:text-brand-red"
                >
                  <span>{link.label}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <ConsultingCta
        headline="Want these run on your job?"
        body="First response inside one business day. Nothing bills until we have agreed there is an engagement and you have seen the estimated hours."
        href={CONSULTING_INTAKE_HREF}
        label="Written inquiry"
      />
    </>
  );
}
