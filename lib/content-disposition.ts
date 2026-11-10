/**
 * One place that builds a `Content-Disposition` header, because there are three
 * byte-serving routes and they had three copies of the same broken expression.
 *
 * Fixes G-001 (REVIEW-NOTE).
 *
 * WHAT WAS BROKEN
 * All three did `filename="${name.replace(/"/g, "")}"`. Stripping the quote is
 * the right instinct and it is not enough: an HTTP header value must be
 * Latin-1, and Node throws `ERR_INVALID_CHAR` while CONSTRUCTING the Response
 * if it is not. So a client whose uploaded receipt is named `reçu.pdf`, or
 * anything Cyrillic, Greek, CJK or emoji, does not get a mangled filename -
 * they get a **500 on a file they successfully uploaded**, and the bytes become
 * unreachable through the UI.
 *
 * It is also a header-injection shape: a newline in a filename is a second
 * header. Upload validation does not currently reject one.
 *
 * WHAT IT DOES NOW - RFC 6266 / RFC 5987, both halves
 *   filename=      an ASCII-only fallback for old clients. Anything outside
 *                  printable ASCII becomes "_", quotes and backslashes go.
 *   filename*=     UTF-8, percent-encoded, which every current browser prefers
 *                  and which carries the real name intact.
 *
 * Emitting both is the point: neither alone is correct for every client.
 */

/** Control characters and anything above printable ASCII. */
const NON_ASCII = new RegExp("[^\\x20-\\x7E]", "g");
/** Characters that would break out of, or confuse, a quoted-string. */
const UNSAFE_QUOTED = new RegExp('["\\\\]', "g");

/**
 * `encodeURIComponent` leaves these, but RFC 5987's `attr-char` does not permit
 * them, so they are percent-encoded by hand.
 */
function rfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    new RegExp("['()*]", "g"),
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
}

export function asciiFallbackName(filename: string): string {
  const cleaned = filename
    .replace(NON_ASCII, "_")
    .replace(UNSAFE_QUOTED, "")
    .trim();
  // A name that was entirely non-ASCII collapses to underscores or nothing;
  // an empty filename= is worse than a generic one.
  return cleaned.replace(/^_+$/, "") || "download";
}

/**
 * @param disposition `inline` for things the admin views in place, `attachment`
 *   for things that should always download. Not caller-formattable on purpose.
 */
export function contentDisposition(
  disposition: "inline" | "attachment",
  filename: string,
): string {
  const ascii = asciiFallbackName(filename);
  const encoded = rfc5987(filename);
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
