import { MediaSlot } from "@/components/admin/media-slot";
import { about } from "@/lib/about";
import { ABOUT_PORTRAIT_KEY, mediaUrl } from "@/lib/media";
import { getMediaIndex } from "@/lib/queries/media";

export const dynamic = "force-dynamic";

export const metadata = { title: "Photos" };

export default async function PhotosAdminPage() {
  // key -> updatedAt epoch; presence means an upload exists, value busts cache.
  const index = await getMediaIndex();

  function has(key: string): boolean {
    return index.has(key);
  }
  function preview(key: string, placeholder: string | null): string | null {
    const v = index.get(key);
    return v ? `${mediaUrl(key)}?v=${v}` : placeholder;
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-6 py-10">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Photos</h1>
        <p className="text-sm text-muted-foreground">
          Upload a real portrait. It replaces the placeholder on the live site
          within a minute. Photos are shrunk automatically before upload.
        </p>
      </div>

      {/* Portrait */}
      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-4 text-lg font-medium">About-page portrait</h2>
        <div className="max-w-xs">
          <MediaSlot
            mediaKey={ABOUT_PORTRAIT_KEY}
            label={about.operator.name}
            previewSrc={preview(ABOUT_PORTRAIT_KEY, null)}
            overridden={has(ABOUT_PORTRAIT_KEY)}
            aspect="aspect-square"
          />
        </div>
      </section>
    </main>
  );
}
