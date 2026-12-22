export const site = {
  name: "Obrador",
};

/** The browser tab's title for one page. The home page has only the site's name. */
export function pageTitle(page: string): string {
  return `${page} · ${site.name}`;
}
