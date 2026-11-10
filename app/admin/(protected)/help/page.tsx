import Link from "next/link";

import { Button } from "@/components/ui/button";
import { contact } from "@/lib/contact";
import { formatCents } from "@/lib/invoicing/money";
import { getHourlyRateCents } from "@/lib/queries/settings";

export const metadata = { title: "Guide" };

// Reads the live published rate (Settings can change it), so this cannot be
// statically prerendered against a build with no DATABASE_URL.
export const dynamic = "force-dynamic";

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-red text-xs font-semibold text-primary-foreground">
        {n}
      </span>
      <span className="text-sm leading-relaxed text-foreground/90">
        {children}
      </span>
    </li>
  );
}

export default async function AdminHelpPage() {
  const rateDisplay = formatCents(await getHourlyRateCents());
  return (
    <main className="mx-auto max-w-3xl space-y-8 px-6 py-10">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Your admin, in plain English
        </h1>
        <p className="text-sm text-muted-foreground">
          Everything on the public site that needs your real content, you can
          add here yourself. Nothing you do can break the site.
        </p>
        <p className="text-sm text-muted-foreground">
          This is the hourly consulting practice — Calendar, Clients and
          Invoices are how you book and bill it. Leads also still holds the
          older remodel-quote requests from before the site split into its
          own brand; nothing new comes in that way anymore, but the history
          is there if you need to look something up.
        </p>
      </div>

      {/* Calendar */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-6">
        <h2 className="text-lg font-medium">
          Set your hours and take bookings (Calendar)
        </h2>
        <p className="text-sm text-muted-foreground">
          People can book an hour with you straight off the website. They pick a
          length, pick a time, and you get an email with a calendar invite
          attached. So does the client.
        </p>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>
            Go to <strong>Calendar</strong>. Scroll to{" "}
            <strong>When you are bookable</strong>.
          </li>
          <li>
            Under <strong>Weekly hours</strong>, pick a day, a start time and an
            end time, then hit <strong>Add these hours</strong>. Do that for each
            day you want to be bookable. These repeat every week.
          </li>
          <li>
            Taking a day off? Under <strong>One-off dates</strong>, pick the
            date, leave it on <strong>Time off</strong>, and add it. Nobody can
            book that day.
          </li>
        </ol>
        <p className="text-sm text-muted-foreground">
          <strong>Until you add weekly hours, nobody can book anything.</strong>{" "}
          The booking page does not show an empty calendar - it says booking is
          not open yet and gives out your phone number instead, so it never
          looks like you are fully booked.
        </p>
        <p className="text-sm text-muted-foreground">
          Turning hours off, or taking a day off, <strong>never</strong> cancels
          an appointment somebody already has. It only stops new ones. To cancel
          a real appointment, use <strong>Cancel</strong> on that booking in the
          Coming up list - that emails the client and puts the time back on the
          calendar.
        </p>
        <p className="text-sm text-muted-foreground">
          A booked hour still has to be billed. The booking does not create an
          invoice on its own: log the time under the client&apos;s engagement the
          way you would any other hour.
        </p>
      </section>

      {/* Testimonials */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-6">
        <h2 className="text-lg font-medium">Add a review (Testimonials)</h2>
        <p className="text-sm text-muted-foreground">
          Real quotes from clients and the agents who refer you. They show up on
          the homepage with star ratings.
        </p>
        <ol className="space-y-2">
          <Step n={1}>
            Go to <strong>Testimonials</strong> in the top menu, then{" "}
            <strong>Add testimonial</strong>.
          </Step>
          <Step n={2}>
            Type the person&apos;s name, what they are (Homeowner, or Realtor +
            their brokerage), the quote, and pick a star rating if they gave
            one.
          </Step>
          <Step n={3}>
            Leave <strong>Published</strong> checked and hit{" "}
            <strong>Add</strong>. It&apos;s on the homepage within a minute.
          </Step>
        </ol>
        <p className="text-xs text-muted-foreground">
          Only add real quotes — the homepage review section stays hidden until
          you add the first one, so there are never fake reviews.
        </p>
        <Button asChild variant="outline" size="sm">
          <Link href="/admin/testimonials">Go to Testimonials</Link>
        </Button>
      </section>

      {/* Photos */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-6">
        <h2 className="text-lg font-medium">Swap in real photos (Photos)</h2>
        <p className="text-sm text-muted-foreground">
          The site ships with stand-in photos. Replace any of them with your own
          and the real photo shows everywhere that image appears.
        </p>
        <ol className="space-y-2">
          {/* ⛔ This step used to promise "every project (before & after), and
              each neighborhood" - the media slots for /work/[slug] and
              /areas/[slug], both deleted in the 2026-08-05 spinoff. The Photos
              screen renders ONE slot: the About-page portrait. A guide that
              describes a screen that does not exist teaches the operator to
              distrust the guide. Corrected 2026-08-12. */}
          <Step n={1}>
            Go to <strong>Photos</strong>. You&apos;ll see your portrait, the
            one photo the site uses of you.
          </Step>
          <Step n={2}>
            Click <strong>Upload</strong> (or <strong>Replace</strong>) on any
            slot and pick a photo from your phone or computer. It shrinks the
            file for you automatically.
          </Step>
          <Step n={3}>
            That&apos;s it — the new photo replaces the stand-in on the live
            site within a minute. Use <strong>Remove</strong> to go back to the
            stand-in.
          </Step>
        </ol>
        <Button asChild variant="outline" size="sm">
          <Link href="/admin/photos">Go to Photos</Link>
        </Button>
      </section>

      {/* Leads */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-6">
        <h2 className="text-lg font-medium">When someone gets in touch (Leads)</h2>
        <p className="text-sm text-muted-foreground">
          Every inquiry from the site lands in <strong>Leads</strong> and emails
          you right away. The person also gets an instant confirmation.
        </p>
        <ol className="space-y-2">
          {/* ⛔ Two stale claims corrected 2026-08-12. This said leads show
              "their budget" - the consulting intake has no budget control, it
              asks what the PROJECT is worth and mirrors the budget column from
              that band. And "a realtor referral shows a blue tag" came from the
              deleted /for-realtors funnel. Both taught Alex to look for
              things that are not on the screen. */}
          <Step n={1}>
            Open <strong>Leads</strong> to see who reached out, what they want,
            roughly what the project is worth, their timeline, any photos they
            attached, and where they came from.
          </Step>
          <Step n={2}>
            Call or email them straight from the lead — the faster you respond,
            the more of them turn into engagements.
          </Step>
          <Step n={3}>
            Set the disposition (Accepted, Waitlisted, Declined, Referred out,
            Closed) so you can keep track. The Leads list filters and counts by
            it, so anything still sitting on <strong>New</strong> or{" "}
            <strong>Information required</strong> is work still waiting on you.
          </Step>
        </ol>
        <p className="text-xs text-muted-foreground">
          Every new lead is <strong>Consulting</strong> — they came in
          through the consulting pages and want you by the hour. The{" "}
          <strong>Remodel</strong> tab is the older, closed-out archive from
          before the site split; the <strong>All lines / Remodel /
          Consulting</strong> buttons at the top switch between them.
        </p>
        <Button asChild variant="outline" size="sm">
          <Link href="/admin/leads">Go to Leads</Link>
        </Button>
      </section>

      {/* Invoicing cockpit */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-6">
        <h2 className="text-lg font-medium">
          Billing an hourly client (Clients &amp; Invoices)
        </h2>
        <p className="text-sm text-muted-foreground">
          This is the paperwork side of the consulting work. You log your hours
          and your receipts as you go, then turn them into an invoice in one
          click. Nothing you enter is visible to anyone until you send it.
        </p>
        <ol className="space-y-2">
          <Step n={1}>
            <strong>Add the client once.</strong> Go to <strong>Clients</strong>{" "}
            &rarr; <strong>Add client</strong>. Name, company, address, email.
            That address is what prints on their invoice, so put it in the way
            they want to see it.
          </Step>
          <Step n={2}>
            <strong>Add an engagement under that client.</strong> An engagement
            is one job you are working on for them. Give it a name they will
            recognise on the bill. It carries your rate, which starts at{" "}
            {rateDisplay} an hour (change your published rate anytime from{" "}
            <Link href="/admin/settings" className="underline">
              Settings
            </Link>
            ), and the expense markup, which starts at 0% until you tell it
            otherwise.
          </Step>
          <Step n={3}>
            <strong>Record the jurisdiction review before you log time.</strong>{" "}
            Open the engagement. The review form sits at the top. Until you fill
            it and set a proceed disposition, the system will refuse to activate
            the engagement or accept hours — that is intentional, not a bug.
          </Step>
          <Step n={4}>
            <strong>Log time as you do it, not at the end of the month.</strong>{" "}
            Pick the engagement, put in the date, the hours, and a plain sentence
            about what you did. Hours go in quarter hours, so 1.25 or 1.5 or 2 -
            anything in between gets rejected rather than silently rounded.
          </Step>
          <Step n={5}>
            <strong>Log expenses the same way.</strong> Date, what it was, who
            you paid, and the amount off the receipt. You can attach a photo of
            the receipt. Untick <strong>markup applies</strong> on anything that
            should be billed at exactly cost.
          </Step>
          <Step n={6}>
            <strong>Make the invoice.</strong> <strong>Invoices</strong> &rarr;{" "}
            <strong>New invoice</strong>, pick the client, and it pulls in every
            hour and every receipt you have not billed yet. Check the total, then
            hit <strong>Issue</strong>. That is the moment it gets its number
            and its due date, and the moment it stops being editable.
          </Step>
          <Step n={7}>
            <strong>Send it.</strong> Sending emails the client a private link to
            their own invoice. That link is the only page on this site anyone can
            see without logging in, so treat it like the invoice itself. If it
            gets forwarded somewhere it should not be, open the invoice and{" "}
            <strong>revoke the link</strong> - the old one stops working
            immediately and you can issue a fresh one.
          </Step>
          <Step n={8}>
            <strong>Record the payment when it lands.</strong> Put in the date,
            the amount, and how they paid. Part payments are fine - the invoice
            moves itself to <strong>Partially paid</strong> and then to{" "}
            <strong>Paid</strong> when the balance hits zero. If a check bounces,
            record a negative payment rather than deleting anything.
          </Step>
        </ol>
        <p className="text-xs text-muted-foreground">
          Need a paper or PDF copy? Open the invoice, hit{" "}
          <strong>Preview / print</strong>, then choose &ldquo;Save as
          PDF&rdquo;. That shows you the document itself, not this screen. It is
          laid out for letter paper and prints the same in light or dark mode.
          It works on a draft too, so you can read the whole thing before you
          issue it.
        </p>
        <p className="text-xs text-muted-foreground">
          Two things are still blank on purpose, because only you can fill them
          in: your <strong>payment instructions</strong> (bank details or where
          to mail a check) and your <strong>expense markup</strong> percent.
          Until you set them, the invoice honestly says to call you to arrange
          payment, and bills expenses at cost.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/clients">Go to Clients</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/invoices">Go to Invoices</Link>
          </Button>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border border-border bg-card p-6">
        <h2 className="text-lg font-medium">Changing the published hourly rate</h2>
        <p className="text-sm text-muted-foreground">
          <Link href="/admin/settings" className="underline">
            Settings
          </Link>{" "}
          is where you change the rate the site and new engagements use. That
          change requires a commercial-authority grant on your login — if the
          save says you cannot change published business terms, the owner needs to
          add your account to <code>commercial_authority</code> once. Existing
          engagements keep the rate they were opened at.
        </p>
      </section>

      <p className="text-sm text-muted-foreground">
        Stuck on anything? Call the owner, or reach the shop line at{" "}
        <a
          href={`tel:${contact.phoneTel}`}
          className="text-brand-blue hover:underline"
        >
          {contact.phoneDisplay}
        </a>
        .
      </p>
    </main>
  );
}
