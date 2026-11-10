import { SettingsForm } from "@/components/admin/settings-form";
import { getPublishedRate } from "@/lib/queries/settings";

/**
 * MUST be force-dynamic - reads the live rate from the DB. A static
 * prerender would bake in whatever rate existed at the last `docker build`
 * (no DATABASE_URL at build time, see the note on app/(marketing)/about/page.tsx).
 */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Settings",
};

export default async function AdminSettingsPage() {
  const { cents: hourlyRateCents } = await getPublishedRate();

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Change your published rate here whenever you want — no need to ask for
          a code change.
        </p>
      </div>

      <SettingsForm hourlyRateCents={hourlyRateCents} />
    </main>
  );
}
