const FALLBACK = "/";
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
    return FALLBACK;
  }
  if (!URL.canParse(value, BASE)) {
    return FALLBACK;
  }

  const url = new URL(value, BASE);
  const path = `${url.pathname}${url.search}${url.hash}`;

  // Checked after normalization: `/..//evil.example` resolves to `//evil.example`.
  if (url.origin !== BASE || path.startsWith("//")) {
    return FALLBACK;
  }
  return path;
}

/** True when `value` is already a normalized path on the current origin. */
export function isSameOriginPath(value: string): boolean {
  return value === sanitizeRedirect(value);
}

const PANEL_PATH = "/_obrador/";

export type PasswordChangeContext = {
  /** Already sanitized with `sanitizeRedirect`. */
  redirect: string;
  /** The signed-in user still has the initial password. */
  initialChange: boolean;
  isAdmin: boolean;
  onAgentHost: boolean;
};

/**
 * Where the change-password page goes after a successful change. The bootstrap
 * admin who lands on the agent host with no particular target is sent to the
 * deployer panel and its "Getting started" guide, not to the agent's own
 * pairing screen. Any specific target, user or host keeps `redirect`.
 */
export function afterPasswordChange(context: PasswordChangeContext): string {
  const firstRun = context.initialChange && context.isAdmin && context.onAgentHost;
  return firstRun && context.redirect === FALLBACK ? PANEL_PATH : context.redirect;
}
