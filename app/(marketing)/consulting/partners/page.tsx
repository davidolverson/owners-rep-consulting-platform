import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";

import { BreadcrumbJsonLd } from "@/components/brand/structured-data";
import { AtmosphereBand } from "@/components/marketing/atmosphere-band";
import { ConsultingCta } from "@/components/marketing/consulting-cta";
import { SheetHero } from "@/components/marketing/sheet-hero";
import { Button } from "@/components/ui/button";
import { consultingPartners, PARTNER_INTAKE_HREF } from "@/lib/consulting";
import { atmosphereBands, sheetGrounds } from "@/lib/marketing-imagery";

// Pure content page. No DB read, so no force-dynamic.

export const metadata: Metadata = {
  title: consultingPartners.metaTitle,
  description: consultingPartners.metaDescription,
  alternates: { canonical: "/consulting/partners" },
  openGraph: {
    title: `${consultingPartners.metaTitle} — Acme Advisory`,
    description: consultingPartners.metaDescription,
    images: [consultingPartners.ogImage],
  },
};

export default function ConsultingPartnersPage() {
  const sheet = consultingPartners;

  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Consulting", url: "/consulting" },
          { name: "Collaboration", url: "/consulting/partners" },
        ]}
      />

      <SheetHero
        eyebrow={sheet.eyebrowRight}
        title={sheet.h1}
        accent={sheet.h1Accent}
        lede={sheet.lede}
        image={sheetGrounds.partners}
        actions={
          <>
            <Button asChild variant="primary" size="lg">
              <Link href="/consulting/schedule">
                Book a Time <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="chrome" size="lg">
              <Link href={PARTNER_INTAKE_HREF}>Written inquiry</Link>
            </Button>
          </>
        }
      />

      <AtmosphereBand
        image={atmosphereBands.partners.image}
        caption={atmosphereBands.partners.caption}
      />

      {/* Who this is for */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            WHO THIS IS FOR
          </p>
          <h2 className="sr-only">Who this is for</h2>

          <ol className="border-t border-border-strong">
            {sheet.partnerTypes.map((p) => (
              <li
                key={p.n}
                className="service-row border-b border-border-strong"
              >
                <div className="grid gap-y-2 px-4 py-7 sm:px-6">
                  <div className="space-y-2">
                    <h3 className="font-display text-xl sm:text-2xl">
                      {p.label}
                    </h3>
                    <p className="max-w-3xl text-sm text-muted-foreground">
                      {p.body}
                    </p>
                    {p.link ? (
                      <p>
                        <Link
                          href={p.link.href}
                          className="mono-label-xs inline-flex items-center gap-2 text-brand-red underline-offset-4 hover:underline"
                        >
                          {p.link.label}
                          <ArrowUpRight className="h-3 w-3" aria-hidden />
                        </Link>
                      </p>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* How to bring a deal */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            HOW TO BRING ME A DEAL
          </p>
          <h2 className="sr-only">How to bring me a deal</h2>
          <div className="grid gap-6 md:grid-cols-3">
            {sheet.howToBring.map((step) => (
              <div key={step.n} className="border-t-2 border-brand-red pt-5">
                <span className="font-display text-4xl leading-none text-brand-red">
                  {step.n}
                </span>
                <h3 className="mt-3 mb-2 font-display text-xl">{step.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* The honest part */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            THE HONEST PART
          </p>
          <div className="border border-border-strong bg-background p-6 sm:p-10">
            <h2 className="mono-label text-brand-red">
              {sheet.honesty.label}
            </h2>
            <p className="mt-4 max-w-3xl text-lg">{sheet.honesty.body}</p>
          </div>

          <ul className="mt-12 border-t border-border-strong">
            {[
              { href: "/consulting/rates", label: "Rate & engagement terms" },
              { href: "/consulting/principles", label: "The eight rules" },
            ].map((link) => (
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
        headline={sheet.cta.headline}
        body="Send the address and the ask. If it is outside what I do, I will say so and point you at whoever it belongs to."
        href={PARTNER_INTAKE_HREF}
        label={sheet.cta.label}
      />
    </>
  );
}
