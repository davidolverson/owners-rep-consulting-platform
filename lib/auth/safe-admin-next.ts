/**
 * Post-login destination for the admin form.
 *
 * `proxy.ts` deliberately does NOT forward `?next=` (open-redirect phishing
 * after a successful sign-in). The login form historically still honored it
 * unvalidated — `https://evil.example` and `//evil.example` both worked.
 *
 * Only same-origin admin paths are allowed: must start with `/admin`, must not
 * start with `//`, and must not contain a scheme.
 */
export function safeAdminNext(raw: string | null | undefined): string {
  if (!raw) return "/admin";
  const value = raw.trim();
  if (!value.startsWith("/admin")) return "/admin";
  if (value.startsWith("//")) return "/admin";
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return "/admin";
  if (value.includes("\\")) return "/admin";
  return value;
}
