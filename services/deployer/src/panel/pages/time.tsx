import type { JSX } from "hono/jsx/jsx-runtime";

export function Time({ iso }: { iso: string }): JSX.Element {
  const readable = `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  return <time datetime={iso}>{readable}</time>;
}
