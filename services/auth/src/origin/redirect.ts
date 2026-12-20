/** Where a page goes when its `redirect` parameter names no safe target. */
export const FALLBACK_REDIRECT = "/";
const BASE = "http://redirect.invalid";

// Browsers treat a backslash as a slash and drop tabs and newlines while
// parsing a URL, which turns values such as `/\evil.example` into another origin.
const UNSAFE_CHARACTERS = /[\\\p{Cc}]/u;

/**
 * Returns `value` when it is a path on the current origin, otherwise `/`.
 * This is the only way a `redirect` parameter may reach a `Location` header
 * or a page script.
 */
export function sanitizeRedirect(value: string | null | undefined): string {
  if (!value?.startsWith("/") || UNSAFE_CHARACTERS.test(value)) {
    return FALLBACK_REDIRECT;
  }
  if (!URL.canParse(value, BASE)) {
    return FALLBACK_REDIRECT;
  }

  const url = new URL(value, BASE);
  const path = `${url.pathname}${url.search}${url.hash}`;

  // Checked after normalization: `/..//evil.example` resolves to `//evil.example`.
  if (url.origin !== BASE || path.startsWith("//")) {
    return FALLBACK_REDIRECT;
  }
  return path;
}

/** True when `value` is already a normalized path on the current origin. */
export function isSameOriginPath(value: string): boolean {
  return value === sanitizeRedirect(value);
}
