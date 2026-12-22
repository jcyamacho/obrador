import type { JSX } from "hono/jsx/jsx-runtime";

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
  '<rect width="32" height="32" rx="7" fill="#171717"/>' +
  '<circle cx="16" cy="16" r="8" fill="none" stroke="#fafafa" stroke-width="4"/>' +
  "</svg>";

// Inline, because the proxy sends `/favicon.ico` on the agent host to the agent.
const HREF = `data:image/svg+xml,${encodeURIComponent(SVG)}`;

export function Favicon(): JSX.Element {
  return <link rel="icon" type="image/svg+xml" href={HREF} />;
}
