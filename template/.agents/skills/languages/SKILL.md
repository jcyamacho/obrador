---
name: languages
description: How to write this website in another language, or to offer it in several languages with an address for each. Read when the user asks for the website in a language other than its current one, for a translation, a second language or a language switcher, and when a page of a website with several languages shows or opens the wrong one.
---

# Languages of the website

The texts of the website's pages are in `src/i18n/`, in one dictionary for each language, and a page
reads them with `texts()`. `site.language` in `src/lib/site.ts` names the main language.

Choose the section by what the user wants, and ask when the request does not say it:

- **The website in another language, and only in that one.** Follow "Write the website in another
  language".
- **The website in several languages.** The addresses of the main language stay as they are, and each
  other language gets a prefix: `/account` and `/es/account`. Follow "Offer the website in several
  languages". When `src/i18n/language.ts` exists, the website already has several, so follow "Change
  a website that has several languages".

In each case, start with "Before you translate" and end with "Check the result".

## Before you translate

- When the website has no `src/i18n/`, its texts are still in its pages. To change its only language,
  translate them where they are, set `site.language`, and skip the steps about dictionaries. To offer
  several languages, first move the texts to a dictionary, as a change of its own. The files in
  `/opt/obrador/template/src/i18n/` show how.
- Tell the user what stays in English, because it belongs to the appliance: the emails to verify an
  address and to reset a password, and the pages under `/_auth/`.
- Look for texts outside the dictionaries: in components, also in `src/components/ui/`, in the
  database, in images and in `public/`. Move the texts of components to the dictionaries. Ask the user what to do with the content of the
  database, such as products or articles, and with the images.
- Agree with the user on the form of address, such as "tú" or "usted", and keep it in every text.
- Write each text as a native speaker would for this website, and not word by word.

## Write the website in another language

The examples change English to Spanish.

1. Rename `src/i18n/en.tsx` to `src/i18n/es.tsx`, and its export `en` to `es`. Translate every text
   and the comment at the top.
2. In `src/i18n/dictionaries.ts`, replace `en` with `es` in the import, in `dictionaries` and in
   `Texts`. For a tag with a hyphen, write the key as a string: `{ "pt-BR": ptBR }`.
3. In `src/lib/site.ts`, set `language` to `"es"`. The type check fails while it names a language
   without a dictionary.

## Offer the website in several languages

The examples add Spanish to a website in English.

### 1. Settle with the user

- Which languages. The browser of every visitor downloads the texts of all of them, so add only those
  that the website needs.
- Which one is the main language. It is the one without a prefix. A published website must keep its
  own, or the links that people already have open another language.
- How the database keeps the content that the user wants translated: a column or a row for each
  language. Follow the rules of this repository for a change of the schema.

By default, a visitor changes the language only with the switcher. When the user asks to choose it by
the settings of the browser, explain the cost first: a search engine or a person who follows a link can
then get a page in another language than the one in the address.

### 2. Add the dictionary

1. Check that no page of the website has an address that starts with the tag of the new language, such
   as `/es`: the prefix would hide it. When one does, ask the user for another address for that page.
2. Create `src/i18n/es.tsx` with the type `Texts`, and translate every text:

   ```tsx
   import type { Texts } from "@/i18n/dictionaries";

   export const es: Texts = {
   ```

3. Add it in `src/i18n/dictionaries.ts`: `export const dictionaries = { en, es };`. Leave `Texts` as
   the type of the first dictionary, `typeof en`, even when that is not the main language.
4. When the new language is the main one, set `language` to `"es"` in `src/lib/site.ts`.
5. In every dictionary, add the texts of the switcher. `name` is the name of the language in the
   language itself:

   ```ts
   language: { name: "Español", choose: "Idioma" },
   ```

From here on, the type check fails when a language lacks a text.

### 3. Choose the language by the address

Copy the two files of this skill into the website:

- `assets/language.ts` to `src/i18n/language.ts`
- `assets/language-links.tsx` to `src/components/language-links.tsx`

Then connect them:

| File | Change |
| --- | --- |
| `src/i18n/texts.ts` | Return `dictionaries[currentLanguage()]`. |
| `src/router.tsx` | Add `rewrite: languageRewrite` to the options of `createRouter`. |
| `src/routes/__root.tsx` | Set `lang={currentLanguage()}` on `<html>`. |
| `src/components/site-header.tsx` | Show `<LanguageSwitcher />`, here or in the header, footer or menu that the website has instead. On a phone, it must fit without a horizontal scroll and without covering another link. |

The links and the redirects of the router get the prefix by themselves, with `to`. An address that
goes around the router does not, so wrap it in `localizePath`:

| File | Address |
| --- | --- |
| `src/components/site-header.tsx` | The page after signing out: `window.location.assign(localizePath("/"))` |
| `src/lib/after-sign-in.ts` | The page after signing in: `window.location.assign(localizePath(destination))` |
| `src/server/auth.ts` | The `redirect({ href: ... })` in `redirectSignedIn` |
| `src/routes/forgot-password.tsx` | The page that the email opens: `redirectTo: localizePath("/reset-password")` |
| `src/components/build-version-guard.tsx` | `localizePath(event.toLocation.href)` in the navigation listener |
| `src/components/admin-dock-bar.tsx` | The link to the preview: `${links.preview}${localizePath(page)}` |

Look for others that the website added:

```sh
grep -rnE 'location\.(assign|replace|href)|href: |href="/|redirectTo' src --include='*.ts' --include='*.tsx'
```

Never wrap an address under `/_auth`, `/_media` or `/_obrador`, a server route such as `/healthz`, or
a file of `public/`.

### 4. Tell search engines

Each page names its other languages with `<LanguageAlternates />`, which needs the public host:

```ts
// src/server/site-host.ts
import { createServerFn } from "@tanstack/react-start";
import { env } from "@/env";

/** The public host of the website. In the preview it is also the host of the live site. */
export const getSiteHost = createServerFn({ method: "GET" }).handler(() => env.APP_HOST);
```

In `src/routes/__root.tsx`, add `host: await getSiteHost()` to what the loader returns, and show
`<LanguageAlternates host={host} />` before `<Outlet />`.

## Change a website that has several languages

- **Add another language.** Follow "Settle with the user" and "Add the dictionary". The switcher and the links for search engines
  show each language in `dictionaries`, so do not copy the files of this skill again: that would undo
  what the website changed in them.
- **A page shows or opens the wrong language.** Find which of these happens:
  - A link, a redirect or a form opens the page in the main language. Its address goes around the
    router. Wrap it in `localizePath`, as in the table of "Choose the language by the address".
  - The address has the right prefix, but a text is in another language. The text is outside the
    dictionaries, was never translated, or was read with `texts()` while the file loads. Read it
    inside the component.
  - Only a text that comes from a server function is in the main language. The first rule below says
    how to correct it.

## Rules for a website with several languages

- A server function that the browser calls does not know the language of the page, because the
  request goes to the function's own address. Return a code or data from it, and choose the text in
  the browser.
- Write dates, numbers and prices with `Intl` and `currentLanguage()`. Give a date a fixed
  `timeZone`. Otherwise, the server and the browser can write different texts.
- When you add a text, add it in every language in the same change.

## Check the result

1. Compare each new dictionary with the original, text by text. The type check does not see a text that
   was left in the old language.
2. Run `bun fmt` and `bun run check`.
3. Look at the home page and at the page with the longest texts in the preview, in each language, at the
   width of a phone and of a computer. No text is cut or covers another one.
4. Sign in with a wrong password. The message is in the language of the page.
5. When the website has several languages, also check these in each one:
   - A link, the back button, signing in and signing out stay in the language.
   - An address that does not exist, and a page that needs a session while signed out, stay in the
     language.
   - The switcher opens the same page in the other language.
   - In the HTML of a page, `<html lang>` names its language, and there is one `<link rel="alternate">`
     for each language, with a complete address that opens that page.

Tell the user that you wrote the translation, so that somebody who speaks the language can read it
before it is published. Say which of these checks you could not do, and why.
