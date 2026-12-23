import { en } from "@/i18n/en";

/** The texts of the website in each of its languages, by the tag of the language. */
export const dictionaries = { en };

/** The tag of a language that the website has texts in. */
export type Language = keyof typeof dictionaries;

/** The texts that every language must have. */
export type Texts = typeof en;
