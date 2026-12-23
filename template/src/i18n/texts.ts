import { dictionaries, type Texts } from "@/i18n/dictionaries";
import { site } from "@/lib/site";

/**
 * The texts of the website. Call it where a text is shown and not while a file loads, because a
 * website with several languages chooses one for each request.
 */
export function texts(): Texts {
  return dictionaries[site.language];
}
