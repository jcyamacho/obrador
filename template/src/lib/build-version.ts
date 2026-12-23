// Keeps a browser tab that loaded an older build from failing after a deploy. A deploy renames
// the files of lazily loaded pages and can remove or rename server functions, so an old tab has
// to load the new build before it goes on.
//
// This file holds the decision. The browser side is in src/components/build-version-guard.tsx.

/** The id of the build this code belongs to. Empty in development and in tests. */
export const buildId = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "";

/** True on the dev server, which serves the preview. */
export const isPreview = buildId === "";

export type VersionTrigger =
  /** The tab became visible again. */
  | "visible"
  /** The user is about to move to another page of the app. */
  | "navigation"
  /** The file of a lazily loaded page could not be fetched. */
  | "chunk-error"
  /** A server function call failed. */
  | "server-fn-error";

export interface VersionSituation {
  trigger: VersionTrigger;
  /** The build of the code running in the tab. */
  clientId: string;
  /** The build the server reports, or null when it could not be asked. */
  serverId: string | null;
  /** A form on the page holds input that a reload would lose. */
  hasUnsavedInput: boolean;
  /** The server build this tab already reloaded for, if any. */
  reloadedFor: string | null;
}

export type VersionAction =
  /** Same build, or no way to tell. */
  | "none"
  /** Do nothing now, and load the next page of the app as a document. */
  | "reload-on-navigation"
  /** Load the page again now. */
  | "reload"
  /** Tell the user a new version is available and let them reload. */
  | "notify";

export function decideVersionAction(situation: VersionSituation): VersionAction {
  const { trigger, clientId, serverId, hasUnsavedInput, reloadedFor } = situation;

  if (!clientId || !serverId || clientId === serverId) {
    return "none";
  }

  // One automatic reload per server build. If the tab is still behind after it, something
  // keeps serving the old code, and reloading again would loop.
  if (reloadedFor === serverId) {
    return "notify";
  }

  if (trigger === "visible") {
    return "reload-on-navigation";
  }

  // A page file also loads when the pointer is over a link, so this is not yet a decision to
  // leave the form. A navigation is one, and it loses the input with or without a reload.
  if (trigger !== "navigation" && hasUnsavedInput) {
    return "notify";
  }

  return "reload";
}
