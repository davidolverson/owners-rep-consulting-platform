import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import {
  BreadcrumbJsonLd,
  FaqJsonLd,
} from "@/components/brand/structured-data";
import { ConsultingCta } from "@/components/marketing/consulting-cta";
import { AtmosphereBand } from "@/components/marketing/atmosphere-band";
import { SheetHero } from "@/components/marketing/sheet-hero";
import { Button } from "@/components/ui/button";
import { CONSULTING_INTAKE_HREF } from "@/lib/consulting";
import {
  buildRatesFaq,
  buildRatesPage,
  buildRateSheet,
  buildSampleInvoice,
  consultingTerms,
  markupSentence,
  minimumSentence,
  retainerSentence,
  travelSentence,
  unusedHoursSentence,
} from "@/lib/consulting-terms";
import { atmosphereBands, sheetGrounds } from "@/lib/marketing-imagery";
import { getPublishedRate } from "@/lib/queries/settings";

/**
 * This page IS the published rate, so it reads the live one on every request.
 *
 * ⛔ force-dynamic is load-bearing, not a precaution. DATABASE_URL is
 * unreachable during the Docker build, so a prerendered version of this page
 * would bake in the coded fallback and publish it forever, with nothing
 * failing. Check the build's route table: this route must be an f.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const copy = buildRatesPage(await getPublishedRate());
  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: { canonical: "/consulting/rates" },
    openGraph: {
      title: `${copy.metaTitle} — Acme Advisory`,
      description: copy.metaDescription,
      images: [copy.ogImage],
    },
  };
}

export default async function ConsultingRatesPage() {
  const rate = await getPublishedRate();
  const ratesPage = buildRatesPage(rate);
  const rateSheet = buildRateSheet(rate);
  const { lines: sampleLines, totalLabel: sampleTotalLabel } =
    buildSampleInvoice(rate);
  const faq = buildRatesFaq(consultingTerms);

  // Confirm-gated sentences. Each renders nothing until Alex sets the term in
  // lib/consulting-terms.ts, so the page reads complete with every gate off.
  const gated = [
    minimumSentence(consultingTerms),
    travelSentence(consultingTerms),
    retainerSentence(consultingTerms),
    unusedHoursSentence(consultingTerms),
  ].filter((s): s is string => s !== null);

  return (
    <>
      <BreadcrumbJsonLd
        crumbs={[
          { name: "Home", url: "/" },
          { name: "Consulting", url: "/consulting" },
          { name: "Rate & Terms", url: "/consulting/rates" },
        ]}
      />
      <FaqJsonLd items={faq} />

      <SheetHero
        eyebrow={ratesPage.eyebrowRight}
        title={ratesPage.h1}
        accent={ratesPage.h1Accent}
        lede={ratesPage.lede}
        image={sheetGrounds.rates}
        actions={
          <>
            <Button asChild variant="primary" size="lg">
              <Link href="/consulting/schedule">
                Book a Time <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="chrome" size="lg">
              <Link href={CONSULTING_INTAKE_HREF}>Written inquiry</Link>
            </Button>
          </>
        }
      />

      {/* Rate sheet */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            THE RATE SHEET
          </p>
          <h2 className="sr-only">Rate sheet</h2>

          <div className="overflow-x-auto border-t border-border-strong">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <caption className="sr-only">
                Consulting rate and payment terms
              </caption>
              <thead>
                <tr className="border-b border-border-strong">
                  <th scope="col" className="mono-label-xs py-3 pr-6">
                    TERM
                  </th>
                  <th scope="col" className="mono-label-xs py-3 pr-6">
                    VALUE
                  </th>
                  <th scope="col" className="mono-label-xs py-3">
                    NOTE
                  </th>
                </tr>
              </thead>
              <tbody>
                {rateSheet.map((row) => (
                  <tr key={row.term} className="border-b border-border">
                    <th
                      scope="row"
                      className="mono-label-xs py-5 pr-6 align-top text-muted-foreground"
                    >
                      {row.term}
                    </th>
                    <td className="py-5 pr-6 align-top font-display text-lg whitespace-nowrap">
                      {row.value}
                    </td>
                    <td className="py-5 align-top text-sm text-muted-foreground">
                      {row.note}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <AtmosphereBand
        image={atmosphereBands.rates.image}
        caption={atmosphereBands.rates.caption}
      />

      {/* What a line item looks like */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            WHAT A LINE ITEM LOOKS LIKE
          </p>

          <div className="mb-10 grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
            <h2 className="font-display text-[clamp(1.75rem,3.5vw,3rem)]">
              {ratesPage.howTimeIsTracked.headline}
              <br />
              <span className="text-brand-red">
                {ratesPage.howTimeIsTracked.headlineAccent}
              </span>
            </h2>
            <p className="max-w-2xl self-end text-lg text-muted-foreground">
              {ratesPage.howTimeIsTracked.body}
            </p>
          </div>

          <p className="mono-label-xs mb-3 text-brand-red">
            {ratesPage.sampleBadge}
          </p>

          <div className="overflow-x-auto border-t border-border-strong">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <caption className="sr-only">
                Example invoice line items, illustration only
              </caption>
              <thead>
                <tr className="border-b border-border-strong">
                  <th scope="col" className="mono-label-xs py-3 pr-4">
                    #
                  </th>
                  <th scope="col" className="mono-label-xs py-3 pr-4">
                    DATE
                  </th>
                  <th scope="col" className="mono-label-xs py-3 pr-4">
                    SERVICE
                  </th>
                  <th scope="col" className="mono-label-xs py-3 pr-4">
                    DESCRIPTION
                  </th>
                  <th
                    scope="col"
                    className="mono-label-xs py-3 pr-4 text-right"
                  >
                    QTY
                  </th>
                  <th
                    scope="col"
                    className="mono-label-xs py-3 pr-4 text-right"
                  >
                    RATE
                  </th>
                  <th scope="col" className="mono-label-xs py-3 text-right">
                    AMOUNT
                  </th>
                </tr>
              </thead>
              <tbody>
                {/* A subtotal is a RENDERED row, not a line item: it carries no
                    number, and its label spans the columns it summarises. Same
                    shape the printed invoice uses, because it is the same
                    grouping code. */}
                {sampleLines.map((line, i) =>
                  line.kind === "subtotal" ? (
                    <tr
                      key={`sample-${i}`}
                      className="border-b border-border-strong"
                    >
                      <th
                        scope="row"
                        colSpan={6}
                        className="py-4 pr-4 text-right text-sm font-medium"
                      >
                        {line.service}
                      </th>
                      <td className="py-4 text-right text-sm font-medium tabular-nums">
                        {line.amount}
                      </td>
                    </tr>
                  ) : (
                    <tr key={`sample-${i}`} className="border-b border-border">
                      <th
                        scope="row"
                        className="mono-label-xs py-5 pr-4 align-top font-normal text-muted-foreground"
                      >
                        {line.n}
                      </th>
                      <td className="py-5 pr-4 align-top text-sm whitespace-nowrap tabular-nums">
                        {line.date}
                      </td>
                      <td className="py-5 pr-4 align-top text-sm">
                        {line.service}
                      </td>
                      <td className="max-w-md py-5 pr-4 align-top text-sm text-muted-foreground">
                        {line.description}
                      </td>
                      <td className="py-5 pr-4 text-right align-top text-sm tabular-nums">
                        {line.qty}
                      </td>
                      <td className="py-5 pr-4 text-right align-top text-sm tabular-nums">
                        {line.rate}
                      </td>
                      <td className="py-5 text-right align-top text-sm tabular-nums">
                        {line.amount}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
              <tfoot>
                <tr>
                  <th
                    scope="row"
                    colSpan={6}
                    className="mono-label-xs py-4 pr-4 text-right"
                  >
                    EXAMPLE TOTAL
                  </th>
                  <td className="py-4 text-right text-sm font-medium tabular-nums">
                    {sampleTotalLabel}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <p className="mt-6 max-w-3xl text-sm text-muted-foreground">
            {ratesPage.sampleNote}
          </p>
        </div>
      </section>

      {/* Expenses */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">EXPENSES</p>
          <h2 className="mb-10 font-display text-[clamp(1.75rem,3.5vw,3rem)]">
            AT COST. <span className="text-brand-red">ON ITS OWN LINE.</span>
          </h2>

          <div className="grid gap-10 lg:grid-cols-[7fr_5fr] lg:gap-16">
            <div>
              <h3 className="mono-label-xs mb-4 text-muted-foreground">
                WHAT TRIGGERS AN EXPENSE
              </h3>
              <ul className="border-t border-border-strong">
                {ratesPage.whatTriggersAnExpense.map((item) => (
                  <li
                    key={item}
                    className="border-b border-border py-4 text-sm"
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mono-label-xs mb-4 text-brand-red">
                WHAT IS NEVER AN EXPENSE
              </h3>
              <ul className="border-t border-border-strong">
                {ratesPage.whatIsNeverAnExpense.map((item) => (
                  <li
                    key={item}
                    className="border-b border-border py-4 text-sm text-muted-foreground"
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-12 border border-border-strong bg-background p-6 sm:p-8">
            <span className="mono-label-xs text-muted-foreground">MARKUP</span>
            <p className="mt-3 max-w-3xl text-lg">
              {markupSentence(consultingTerms)}
            </p>
            {gated.length > 0 ? (
              <ul className="mt-6 space-y-3 border-t border-border pt-6">
                {gated.map((sentence) => (
                  <li key={sentence} className="max-w-3xl text-sm">
                    {sentence}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </section>

      {/* The terms that bind */}
      <section className="border-b border-border-strong">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">
            THE TERMS THAT BIND
          </p>
          <div className="grid gap-10 lg:grid-cols-[2fr_1fr] lg:gap-16">
            <div>
              <h2 className="sr-only">The terms that bind</h2>
              <p className="max-w-2xl text-lg">
                {ratesPage.engagementLetterCloser}
              </p>
            </div>
            <div className="self-center">
              <div className="inline-block self-start">
                <div className="stamp text-base">
                  {ratesPage.engagementLetterStamp.line1}
                  <span className="mt-1 text-xs opacity-80">
                    {ratesPage.engagementLetterStamp.line2}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Questions */}
      <section className="border-b border-border-strong bg-surface">
        <div className="mx-auto max-w-[1440px] px-6 py-20">
          <p className="mono-label-xs mb-6 text-brand-red sm:mb-8">QUESTIONS</p>
          <h2 className="mb-10 font-display text-[clamp(1.75rem,3.5vw,3rem)]">
            ON THE <span className="text-brand-red">MONEY.</span>
          </h2>
          <dl className="border-t border-border-strong">
            {faq.map((item) => (
              <div
                key={item.question}
                className="grid gap-2 border-b border-border py-6 lg:grid-cols-[1fr_2fr] lg:gap-12"
              >
                <dt className="font-display text-lg sm:text-xl">
                  {item.question}
                </dt>
                <dd className="max-w-2xl text-muted-foreground">
                  {item.answer}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <ConsultingCta
        headline="Know the number before you start."
        body="First response inside one business day. You see the estimated block of hours before anything bills."
        href={CONSULTING_INTAKE_HREF}
        label="Written inquiry"
      />
    </>
  );
}
