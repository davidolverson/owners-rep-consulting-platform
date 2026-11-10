"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { deleteMedia, uploadMedia } from "@/lib/actions/media";
import { downscaleImage } from "@/lib/image-downscale";

/**
 * One uploadable image slot (e.g. a project's "after" photo, or the portrait).
 * Downscales client-side then stores via the media action. Shows the current
 * image (uploaded override or bundled placeholder).
 */
export function MediaSlot({
  mediaKey,
  label,
  previewSrc,
  overridden,
  aspect = "aspect-[4/3]",
}: {
  mediaKey: string;
  label: string;
  /** Current image to show, or null when there's no placeholder. */
  previewSrc: string | null;
  overridden: boolean;
  aspect?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Pick an image file.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const photo = await downscaleImage(file);
      const result = await uploadMedia(mediaKey, photo);
      if (!result.ok) setError(result.error);
      else router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onRemove() {
    if (!window.confirm("Remove this photo and go back to the placeholder?"))
      return;
    setBusy(true);
    setError(null);
    const result = await deleteMedia(mediaKey);
    setBusy(false);
    if (!result.ok) setError(result.error);
    else router.refresh();
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="mono-label-xs opacity-70">{label}</p>
        {overridden ? (
          <span className="text-[10px] uppercase tracking-wide text-brand-blue">
            Real photo
          </span>
        ) : (
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Placeholder
          </span>
        )}
      </div>

      <div
        className={`relative ${aspect} w-full overflow-hidden border border-border bg-muted`}
      >
        {previewSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewSrc}
            alt={label}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
            No photo yet
          </div>
        )}
        {busy ? (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70 text-xs">
            Working…
          </div>
        ) : null}
      </div>

      {error ? <p className="text-xs text-brand-red">{error}</p> : null}

      <div className="flex items-center gap-2">
        <label>
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={onPick}
            disabled={busy}
          />
          <span className="inline-flex h-8 cursor-pointer items-center rounded-md border border-border bg-card px-3 text-xs hover:bg-foreground/[0.04]">
            {overridden ? "Replace" : "Upload"}
          </span>
        </label>
        {overridden ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRemove}
            disabled={busy}
            className="text-brand-red hover:text-brand-red"
          >
            Remove
          </Button>
        ) : null}
      </div>
    </div>
  );
}
