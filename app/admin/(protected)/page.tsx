import Link from "next/link";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatCents } from "@/lib/invoicing/money";
import { todayIso } from "@/lib/invoicing/dates";
import { getBookingCounts } from "@/lib/queries/scheduling";
import { getHourlyRateCents } from "@/lib/queries/settings";

export const metadata = {
  title: "Admin",
};

// Reads the bookings table for the "today / coming up" counters, so it cannot
// be statically prerendered against a build with no DATABASE_URL.
export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  const [counts, hourlyRateCents] = await Promise.all([
    getBookingCounts(todayIso()),
    getHourlyRateCents(),
  ]);
  const rateDisplay = formatCents(hourlyRateCents);

  return (
    <main className="mx-auto max-w-7xl px-6 py-10 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Your calendar, inbound leads, billing, and the content that shows on
          the site.
        </p>
      </div>

      <Link
        href="/admin/help"
        className="flex items-center justify-between gap-4 rounded-lg border border-brand-blue/30 bg-brand-blue/[0.04] px-5 py-4 transition-colors hover:bg-brand-blue/[0.08]"
      >
        <div>
          <p className="font-medium">New here? Start with the quick guide</p>
          <p className="text-sm text-muted-foreground">
            How to add reviews, swap in real photos, and handle inquiries —
            in plain English.
          </p>
        </div>
        <span aria-hidden className="text-brand-blue">
          →
        </span>
      </Link>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Link href="/admin/calendar" className="block">
          <Card className="h-full transition-colors hover:border-brand-blue/40">
            <CardHeader>
              <CardTitle>
                Calendar
                {counts.today > 0 ? (
                  <span className="ml-2 rounded-full bg-brand-red px-2 py-0.5 text-xs font-medium text-primary-foreground align-middle">
                    {counts.today} today
                  </span>
                ) : null}
              </CardTitle>
              <CardDescription>
                Consultations people booked themselves, and the hours you are
                bookable in.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {counts.upcoming === 0
                ? "Set your weekly hours →"
                : `${counts.upcoming} coming up →`}
            </CardContent>
          </Card>
        </Link>

        <Link href="/admin/leads" className="block">
          <Card className="h-full transition-colors hover:border-brand-blue/40">
            <CardHeader>
              <CardTitle>Leads</CardTitle>
              <CardDescription>
                Inbound inquiries. Sort, filter, set the disposition, view
                photos.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              View all leads →
            </CardContent>
          </Card>
        </Link>

        <Link href="/admin/testimonials" className="block">
          <Card className="h-full transition-colors hover:border-brand-blue/40">
            <CardHeader>
              <CardTitle>Testimonials</CardTitle>
              <CardDescription>
                Add client &amp; agent reviews. Published ones show on the
                homepage with star ratings.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Manage testimonials →
            </CardContent>
          </Card>
        </Link>

        <Link href="/admin/clients" className="block">
          <Card className="h-full transition-colors hover:border-brand-blue/40">
            <CardHeader>
              <CardTitle>Clients</CardTitle>
              <CardDescription>
                The people you consult for. Set their rate, log your hours and
                expenses, and see what&apos;s waiting to be billed.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Manage clients →
            </CardContent>
          </Card>
        </Link>

        <Link href="/admin/invoices" className="block">
          <Card className="h-full transition-colors hover:border-brand-blue/40">
            <CardHeader>
              <CardTitle>Invoices</CardTitle>
              <CardDescription>
                Build an invoice from your unbilled work, send it, and record
                what comes in. {rateDisplay}/hr plus expenses, to the
                quarter hour.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Manage invoices →
            </CardContent>
          </Card>
        </Link>

        <Link href="/admin/photos" className="block">
          <Card className="h-full transition-colors hover:border-brand-blue/40">
            <CardHeader>
              <CardTitle>Photos</CardTitle>
              <CardDescription>
                Upload real before/after project photos and a portrait. They
                replace the placeholders on the live site.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Manage photos →
            </CardContent>
          </Card>
        </Link>

        <Link href="/admin/settings" className="block">
          <Card className="h-full transition-colors hover:border-brand-blue/40">
            <CardHeader>
              <CardTitle>Settings</CardTitle>
              <CardDescription>
                Your published rate is {rateDisplay}/hr. Change it here
                whenever you want — no code change needed.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Edit rate →
            </CardContent>
          </Card>
        </Link>
      </div>
    </main>
  );
}
