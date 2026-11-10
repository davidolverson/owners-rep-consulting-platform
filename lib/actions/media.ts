"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";

import { requireSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { siteMedia } from "@/lib/db/schema/content";
import { isAllowedMediaKey } from "@/lib/media";
import { verifyDeclaredImageType } from "@/lib/upload-signature";
import {
  MAX_PHOTO_BYTES,
  photoInputSchema,
  type PhotoInput,
} from "@/lib/validators/lead";

export type MediaActionResult = { ok: true } | { ok: false; error: string };

function base64ByteLength(b64: string): number {
  const len = b64.length;
  if (len === 0) return 0;
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((len * 3) / 4) - pad;
}

/** Revalidate every public surface that can show an override. */
function revalidatePublic() {
  revalidatePath("/");
  revalidatePath("/about");
  revalidatePath("/admin/photos");
}

export async function uploadMedia(
  key: string,
  photo: PhotoInput,
): Promise<MediaActionResult> {
  await requireSession();

  if (!isAllowedMediaKey(key)) {
    return { ok: false, error: "Unknown image slot." };
  }

  const parsed = photoInputSchema.safeParse(photo);
  if (!parsed.success) {
    return { ok: false, error: "That image didn't validate. Try another." };
  }

  const byteSize = base64ByteLength(parsed.data.dataBase64);
  if (byteSize > MAX_PHOTO_BYTES) {
    return { ok: false, error: "That image is too large after processing." };
  }

  // SEC-001: the declared type is client-supplied, and these bytes are served
  // back from our own origin with that type in the Content-Type header. This
  // route is PUBLIC and unauthenticated on read, so it is the highest-value of
  // the three upload paths to get right.
  const signature = verifyDeclaredImageType(
    parsed.data.dataBase64,
    parsed.data.contentType,
  );
  if (!signature.ok) {
    return { ok: false, error: "That file isn't a JPG, PNG, or WebP image." };
  }

  try {
    await db
      .insert(siteMedia)
      .values({
        key,
        contentType: parsed.data.contentType,
        byteSize,
        dataBase64: parsed.data.dataBase64,
      })
      .onConflictDoUpdate({
        target: siteMedia.key,
        set: {
          contentType: parsed.data.contentType,
          byteSize,
          dataBase64: parsed.data.dataBase64,
          updatedAt: new Date(),
        },
      });
    revalidatePublic();
    return { ok: true };
  } catch (err) {
    console.error("uploadMedia failed", err);
    return { ok: false, error: "Couldn't save the image. Try again." };
  }
}

export async function deleteMedia(key: string): Promise<MediaActionResult> {
  await requireSession();
  if (!isAllowedMediaKey(key)) return { ok: false, error: "Unknown image slot." };
  try {
    await db.delete(siteMedia).where(eq(siteMedia.key, key));
    revalidatePublic();
    return { ok: true };
  } catch (err) {
    console.error("deleteMedia failed", err);
    return { ok: false, error: "Couldn't remove the image. Try again." };
  }
}
