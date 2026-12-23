import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { dictionaries, type Language } from "@/i18n/dictionaries";
import { site } from "@/lib/site";

// The address of a page says its language. An address without a prefix is in the main language, which
// is `site.language`. The same address after the tag of another language, `/<tag>/account`, is the
// same page in that language. The routes in `src/routes/` do not know about the prefix, because the
// router removes it from every address that it reads and adds it to every link.

export const languages = Object.keys(dictionaries) as Language[];

function languageOfPath(pathname: string): Language {
  const prefix = pathname.split("/")[1];
  return languages.find((one) => one === prefix && one !== site.language) ?? site.language;
}

function requestedPath(): string {
  try {
    return new URL(getRequest().url).pathname;
  } catch {
    // Outside a request, as in a test, there is no address to read.
    return "/";
  }
}

/**
 * The language of the page that is shown. A server function that the browser calls cannot know it,
 * because the request goes to the function's own address, and gets the main language.
 */
export const currentLanguage = createIsomorphicFn()
  .server(() => languageOfPath(requestedPath()))
  .client(() => languageOfPath(window.location.pathname));

/** The address of a page in one language. `path` is the address without a prefix. */
export function pathIn(language: Language, path: string): string {
  if (language === site.language) {
    return path;
  }

  return path === "/" ? `/${language}` : `/${language}${path}`;
}

/**
 * The address of a page in the language that is shown now. Links and redirects of the router do
 * this by themselves. Use it for an address that goes around the router, as in
 * `window.location.assign`.
 */
export function localizePath(path: string): string {
  return pathIn(currentLanguage(), path);
}

/** The option `rewrite` of the router. */
export const languageRewrite = {
  input: ({ url }: { url: URL }): URL => {
    const language = languageOfPath(url.pathname);

    if (language !== site.language) {
      url.pathname = url.pathname.slice(language.length + 1) || "/";
    }

    return url;
  },
  output: ({ url }: { url: URL }): URL => {
    url.pathname = localizePath(url.pathname);
    return url;
  },
};
