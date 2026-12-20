import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import { OpenIcon } from "./icons.tsx";

type OpenLinkProps = {
  href: string;
  primary?: boolean;
  // The name for a screen reader, when the visible text alone does not say what opens.
  label?: string;
  children: Child;
};

// A button that opens a part of the installation. It opens in a new tab, so the panel stays
// where it is.
export function OpenLink({ href, primary = false, label, children }: OpenLinkProps): JSX.Element {
  return (
    <a
      class={primary ? "button primary" : "button"}
      href={href}
      target="_blank"
      rel="noopener"
      aria-label={label}
    >
      <OpenIcon />
      {children}
    </a>
  );
}
