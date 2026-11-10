import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { contact } from "@/lib/contact";

/**
 * Closing chrome strip shared by every /consulting sheet (and mirrored on
 * about / legal). Always dark (`bg-chrome`) so dark-default Obsidian Capital
 * does not flip this strip to ivory via `surface-inverted`.
 *
 * Phone link uses `text-brand-red` on chrome (pack gold on #0B0B0D = 9.35:1),
 * not `text-brand-red-paper` (that token is for ivory inverted strips).
 */
/** The calendar. One constant so every sheet's primary action agrees. */
export const SCHEDULE_HREF = "/consulting/schedule";

export function ConsultingCta({
  headline,
  body,
  href,
  label,
  showSchedule = true,
}: {
  headline: string;
  body: string;
  /** The secondary route - the written intake form. */
  href: string;
  label: string;
  /** Off only on the calendar itself, where the button would point at the page. */
  showSchedule?: boolean;
}) {
  return (
    <section className="relative overflow-hidden bg-chrome text-chrome-foreground">
      <div
        aria-hidden
        className="absolute inset-0 opacity-25"
        style={{
          backgroundImage: "url(/img/textures/black-gold-marble.webp)",
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      />
      <div className="relative mx-auto flex max-w-[1440px] flex-col gap-8 px-6 py-16 sm:flex-row sm:items-center sm:justify-between sm:py-20">
        <div className="max-w-xl space-y-3">
          <p className="font-display text-3xl leading-snug sm:text-4xl">{headline}</p>
          <p className="leading-relaxed text-chrome-muted">{body}</p>
          <p>
            <span className="text-chrome-muted">Rather talk it through? Call or text</span>{" "}
            <a
              href={`tel:${contact.phoneTel}`}
              className="text-brand-red underline underline-offset-4 transition-colors hover:text-brand-red-strong"
            >
              {contact.phoneDisplay}
            </a>
            <span className="text-chrome-muted">.</span>
          </p>
        </div>
        {/*
          BOOKING IS THE PRIMARY ACTION ON EVERY CONSULTING SHEET.
          It ends with an appointment; the intake form ends with a wait for a
          callback. The form keeps a real, visible link rather than being
          replaced - some people would genuinely rather write it out first.
        */}
        <div className="flex flex-none flex-col items-start gap-3 sm:items-end">
          {showSchedule ? (
            <Button asChild variant="primary" size="lg">
              <Link href={SCHEDULE_HREF}>
                Book a Time <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          ) : null}
          {/*
            `min-h`/`py` here are the TARGET SIZE, not decoration. Measured at
            390px this link was 122x14, under the 24x24 of WCAG 2.5.8. The
            standard's inline exception does not rescue it - that covers a link
            sitting inside a sentence, and this is a standalone action in a flex
            column, so nothing constrains its height except what is set here.
          */}
          <Link
            href={href}
            className="inline-flex min-h-[24px] items-center py-1 mono-label-xs text-brand-red underline underline-offset-4"
          >
            {label} →
          </Link>
        </div>
      </div>
    </section>
  );
}
