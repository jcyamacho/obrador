const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first character as a person sees it: an emoji takes several positions of a string. */
function firstCharacter(word: string): string {
  const [first] = characters.segment(word);
  return first?.segment ?? "";
}

/** One character for the first word of a name and one for the last, or `?` without a name. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const chosen = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
  const letters = chosen.map((word) => firstCharacter(word ?? ""));

  return letters.join("").toUpperCase() || "?";
}
