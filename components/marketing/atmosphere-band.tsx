import Image from "next/image";

import { cn } from "@/lib/utils";

/**
 * Full-bleed photographic break between interior sheet sections.
 *
 * Interior marketing pages were reading as type-only after the homepage's
 * cinematic hero. This band reuses reviewed Anytown project photography —
 * never stock, never invented towers — so the funnel keeps one visual language.
 */
export function AtmosphereBand({
  image,
  caption,
  className,
}: {
  image: string;
  /** Mono stamp only — location / work type, not a marketing claim. */
  caption?: string;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "relative isolate h-[min(44vh,440px)] overflow-hidden border-b border-border-strong bg-chrome",
        className,
      )}
      aria-hidden={caption ? undefined : true}
    >
      <Image
        src={image}
        alt=""
        fill
        sizes="100vw"
        className="img-settle object-cover object-center"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/45"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-black/50 via-transparent to-transparent"
      />
      {caption ? (
        <div className="absolute inset-x-0 bottom-0">
          <div className="mx-auto max-w-[1440px] px-6 pb-8 pt-16">
            <p className="mono-label-xs text-brand-red">{caption}</p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
