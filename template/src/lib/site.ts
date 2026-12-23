export const site = {
  name: "Obrador",
  /**
   * The language that the texts of the website are written in, as a tag such as "en" or "pt-BR".
   * Screen readers choose the pronunciation by it, and browsers decide whether to offer a
   * translation.
   */
  language: "en",
  /** Whether pages, messages and dialogs are animated. See src/styles/motion.css. */
  motion: true,
};

/** The browser tab's title for one page. The home page has only the site's name. */
export function pageTitle(page: string): string {
  return `${page} · ${site.name}`;
}
