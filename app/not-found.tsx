import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-[1440px] flex-col justify-center px-6 py-24">
      <p className="mono-label-xs mb-10 text-brand-red">NOT FOUND</p>

      <h1 className="font-display text-[clamp(40px,12vw,160px)]">
        SHEET
        <br />
        <span className="text-brand-red">MISSING.</span>
      </h1>

      <p className="mt-6 max-w-md text-muted-foreground">
        That route doesn&apos;t exist or has moved. The sheet you wanted
        isn&apos;t in this binder.
      </p>

      <div className="mt-10 flex flex-wrap gap-3">
        <Button asChild variant="outline">
          <Link href="/">Back to Sheet 00</Link>
        </Button>
        <Button asChild variant="primary">
          <Link href="/consulting/schedule">Book a Time →</Link>
        </Button>
      </div>
    </main>
  );
}
