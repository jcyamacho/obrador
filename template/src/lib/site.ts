import { createIsomorphicFn } from "@tanstack/react-start";
import type { Language } from "@/i18n/dictionaries";

/**
 * The name that an administrator gave the website in the variable SITE_NAME, if any. The server
 * writes it on the `html` element, where the browser reads it. This file also runs in the browser,
 * so it cannot take the variable from src/env.ts.
 */
const nameFromEnvironment = createIsomorphicFn()
  .server(() => process.env.SITE_NAME)
  .client(() => document.documentElement.dataset.siteName);

export const site = {
  /** The text is the name of a website without SITE_NAME. */
  name: nameFromEnvironment() || "Obrador",
  /**
   * The language of the website, as a tag such as "en" or "pt-BR". Its texts are in src/i18n/.
   * Screen readers choose the pronunciation by it, and browsers decide whether to offer a
   * translation.
   */
  language: "en" satisfies Language as Language,
  /** Whether pages, messages and dialogs are animated. See src/styles/motion.css. */
  motion: true,
};

/** The browser tab's title for one page. The home page has only the site's name. */
export function pageTitle(page: string): string {
  return `${page} · ${site.name}`;
}
