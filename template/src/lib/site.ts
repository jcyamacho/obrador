import type { Language } from "@/i18n/dictionaries";

export const site = {
  name: "Obrador",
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
