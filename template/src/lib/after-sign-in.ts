import { safeRedirectPath } from "@/lib/redirect";
import { destinationAfterSignIn } from "@/server/auth";

/**
 * Opens the page a user gets after signing in. It is a full page load, so the server renders the
 * page with the session as it is now. The user is signed in already, so when the lookup of the
 * destination fails, the form must not ask for the password again.
 */
export async function openPageAfterSignIn(requested: string | undefined): Promise<void> {
  const destination = await destinationAfterSignIn(requested).catch(() =>
    safeRedirectPath(requested, "/account"),
  );
  window.location.assign(destination);
}
