import type { PhotoInput } from "@/lib/validators/lead";

/**
 * Client-side image downscaling. Phone photos arrive at 3–12MB; we resize the
 * longest edge to ~1600px and re-encode JPEG so each upload is typically well
 * under 500KB. Keeps server payloads small and avoids object storage entirely.
 *
 * Browser-only (uses Image + canvas + FileReader). Import only from a
 * "use client" component.
 */

const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.82;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read that image."));
    img.src = src;
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      // Strip the "data:<type>;base64," prefix — we store raw base64.
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not encode that image."));
    reader.readAsDataURL(blob);
  });
}

/** Downscale a single image File into a server-ready PhotoInput. */
export async function downscaleImage(file: File): Promise<PhotoInput> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);

    const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image processing isn't supported here.");
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    if (!blob) throw new Error("Could not process that image.");

    const dataBase64 = await blobToBase64(blob);
    const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";

    return {
      filename: `${baseName}.jpg`.slice(0, 255),
      contentType: "image/jpeg",
      dataBase64,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
