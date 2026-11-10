import { NextResponse } from "next/server";

import { getMedia } from "@/lib/queries/media";

/**
 * Serves an owner-uploaded image override by key. Public (these are public
 * marketing photos). Only hit for keys that exist (ManagedImage renders the
 * static placeholder otherwise), so a miss is a genuine 404.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ key: string[] }> },
) {
  const { key: parts } = await params;
  const key = parts.join(":");

  const media = await getMedia(key);
  if (!media) return new NextResponse("Not found", { status: 404 });

  const bytes = Buffer.from(media.dataBase64, "base64");
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": media.contentType,
      "Content-Length": String(bytes.byteLength),
      // Short cache so a re-upload propagates quickly; public since marketing.
      "Cache-Control": "public, max-age=60, must-revalidate",
    },
  });
}
