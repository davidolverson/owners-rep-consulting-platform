import Link from "next/link";
import { redirect } from "next/navigation";

import { SignOutButton } from "@/components/auth/sign-out-button";
import { getSession } from "@/lib/auth/session";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  // Belt-and-suspenders: middleware already optimistic-checks the cookie,
  // but a forged cookie could land us here. Hard-verify on the server.
  if (!session) redirect("/admin/login");

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-6 py-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link
              href="/admin"
              className="text-sm font-semibold tracking-tight"
            >
              Acme Advisory · Admin
            </Link>
            {/* flex-wrap, not a wider gap: eight items plus the wordmark
                overflows a phone otherwise, and a horizontally scrolling admin
                header is how a nav item becomes unreachable. */}
            <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <Link href="/admin/calendar" className="hover:text-foreground">
                Calendar
              </Link>
              <Link href="/admin/leads" className="hover:text-foreground">
                Leads
              </Link>
              <Link href="/admin/clients" className="hover:text-foreground">
                Clients
              </Link>
              <Link href="/admin/invoices" className="hover:text-foreground">
                Invoices
              </Link>
              <Link
                href="/admin/testimonials"
                className="hover:text-foreground"
              >
                Testimonials
              </Link>
              <Link href="/admin/network" className="hover:text-foreground">
                Network
              </Link>
              <Link href="/admin/photos" className="hover:text-foreground">
                Photos
              </Link>
              <Link href="/admin/settings" className="hover:text-foreground">
                Settings
              </Link>
              <Link href="/admin/help" className="hover:text-foreground">
                Guide
              </Link>
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground hidden sm:inline">
              {session.user.email}
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>

      <div className="flex-1 bg-background">{children}</div>
    </div>
  );
}
