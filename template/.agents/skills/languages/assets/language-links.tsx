import { useLocation } from "@tanstack/react-router";
import { dictionaries } from "@/i18n/dictionaries";
import { currentLanguage, languages, pathIn } from "@/i18n/language";
import { texts } from "@/i18n/texts";

/**
 * Links to this page in each language. They are plain links and not links of the router, because
 * the whole document has to load again in the other language.
 */
export function LanguageSwitcher() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const search = useLocation({ select: (location) => location.searchStr });
  const current = currentLanguage();

  return (
    <nav aria-label={texts().language.choose} className="flex items-center gap-3 text-sm">
      {languages.map((language) => (
        <a
          key={language}
          href={`${pathIn(language, pathname)}${search}`}
          lang={language}
          hrefLang={language}
          aria-current={language === current ? "true" : undefined}
          className="text-muted-foreground hover:text-foreground aria-[current=true]:font-medium aria-[current=true]:text-foreground"
        >
          {dictionaries[language].language.name}
        </a>
      ))}
    </nav>
  );
}

/**
 * Tells search engines that this page exists in the other languages. React moves the elements to
 * the `<head>`. `host` is the public host of the website, because these addresses must be complete.
 */
export function LanguageAlternates({ host }: { host: string }) {
  const pathname = useLocation({ select: (location) => location.pathname });

  return languages.map((language) => (
    <link
      key={language}
      rel="alternate"
      hrefLang={language}
      href={`https://${host}${pathIn(language, pathname)}`}
    />
  ));
}
