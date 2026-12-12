const placeholderOrigin = "http://app.invalid";

/**
 * Returns `value` only when it is a path on this origin, else `fallback`. A redirect target comes
 * from the URL, so without this check a crafted link could send a user to another site after
 * sign-in.
 */
export function safeRedirectPath(value: string | undefined, fallback = "/app"): string {
  if (!value?.startsWith("/")) {
    return fallback;
  }

  const url = URL.parse(value, placeholderOrigin);

  if (!url || url.origin !== placeholderOrigin) {
    return fallback;
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

/** The change-password page lives on the auth server, outside this app's router. */
export function changePasswordPath(returnTo: string): string {
  return `/_auth/change-password?redirect=${encodeURIComponent(returnTo)}`;
}
