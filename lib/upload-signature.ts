/**
 * Magic-byte verification for uploaded images. Part of SEC-001
 * (REVIEW-NOTE).
 *
 * WHY THE DECLARED TYPE IS NOT ENOUGH
 * Every upload path already constrains the DECLARED content type to a closed
 * enum of three raster types, which is what keeps `image/svg+xml` out. But the
 * declared type is supplied by the client and was never compared to the actual
 * bytes, and those bytes are later served back from our own origin with that
 * declared type in the Content-Type header. A file declared `image/png` whose
 * body is HTML relied entirely on the browser choosing not to sniff.
 *
 * This closes the gap at the write path, which is the right place: rejecting on
 * the way in means the bytes at rest are always what they claim to be, so every
 * reader inherits the guarantee without having to re-check.
 *
 * ⛔ This is NOT an image-processing subsystem, and it should not grow into one.
 * It reads a handful of leading bytes. It does not decode, re-encode, strip
 * metadata or resize. Decoding untrusted image data in-process would ADD attack
 * surface to a control whose job is to reduce it.
 */

/** The raster types this application accepts. Mirrors the validator enums. */
export type SniffedImageType = "image/jpeg" | "image/png" | "image/webp";

/** Longest prefix any check below needs (WebP needs 12). */
const MAX_SIGNATURE_BYTES = 12;

function startsWith(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

/**
 * Identify an image from its leading bytes, or null if it is not one of the
 * three accepted types.
 *
 * Returns null rather than throwing, and null means REJECT. Unknown and
 * unreadable both land here deliberately: fail closed, matching how the
 * authority and jurisdiction gates behave. An empty or truncated buffer is not
 * "probably fine".
 */
export function sniffImageType(buf: Buffer): SniffedImageType | null {
  if (!Buffer.isBuffer(buf) || buf.length < MAX_SIGNATURE_BYTES) return null;

  // JPEG: FF D8 FF. Every JPEG variant (JFIF, Exif, raw) shares this.
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return "image/jpeg";

  // PNG: the 8-byte signature. The trailing bytes matter - 0D 0A and 1A catch
  // transfers that mangled line endings, which is precisely the class of
  // corruption this repository has been dealing with elsewhere today.
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }

  // WebP: RIFF....WEBP - a RIFF container whose form type is WEBP. Both halves
  // are required; "RIFF" alone is also AVI and WAV.
  if (
    startsWith(buf, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return "image/webp";
  }

  return null;
}

export type SignatureCheck =
  | { ok: true; type: SniffedImageType }
  | { ok: false; reason: "unreadable" | "unrecognised" | "mismatch" };

/**
 * Verify that base64 payload's real type matches what the client declared.
 *
 * Takes the declared type as a plain string because callers have already
 * narrowed it through their zod enum; this function's job is the byte check,
 * not re-validating the enum.
 */
export function verifyDeclaredImageType(
  dataBase64: string,
  declaredType: string,
): SignatureCheck {
  let head: Buffer;
  try {
    // Only the prefix is needed. Decoding the whole payload to read 12 bytes
    // would mean allocating megabytes per call for no benefit. base64 encodes
    // 3 bytes per 4 chars, so 32 chars comfortably covers 12 bytes.
    head = Buffer.from(dataBase64.slice(0, 32), "base64");
  } catch {
    return { ok: false, reason: "unreadable" };
  }

  const actual = sniffImageType(head);
  if (!actual) return { ok: false, reason: "unrecognised" };
  if (actual !== declaredType) return { ok: false, reason: "mismatch" };
  return { ok: true, type: actual };
}
