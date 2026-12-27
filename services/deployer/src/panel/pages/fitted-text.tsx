import type { JSX } from "hono/jsx/jsx-runtime";

type FittedTextProps = { long: string; short: string };

// The text of a control that has no room for its long form on a phone. The stylesheet shows one of
// the two. Give the control the long text as its `aria-label` when the short one alone is unclear.
export function FittedText({ long, short }: FittedTextProps): JSX.Element {
  return (
    <>
      <span class="text-long">{long}</span>
      <span class="text-short">{short}</span>
    </>
  );
}
