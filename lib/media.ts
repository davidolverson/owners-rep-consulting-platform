/**
 * Owner-uploadable image slots. Keys are stable strings stored in site_media;
 * the public URL is /api/media/<key-with-slashes>. ManagedImage uses an
 * override when its key is present, else the bundled placeholder.
 */
export const ABOUT_PORTRAIT_KEY = "about:portrait";

/** Network card art for Example Community — the proposed site plan. */
export const NETWORK_COMMUNITY_KEY = "network:partner-community.webp";

/** Public URL for a media key (key segments joined by "/"). */
export function mediaUrl(key: string): string {
  return `/api/media/${key.split(":").join("/")}`;
}

/** The full set of keys the admin is allowed to write — guards the action. */
export function allowedMediaKeys(): Set<string> {
  return new Set<string>([ABOUT_PORTRAIT_KEY, NETWORK_COMMUNITY_KEY]);
}

export function isAllowedMediaKey(key: string): boolean {
  return allowedMediaKeys().has(key);
}
