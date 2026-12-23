import type { JSX } from "hono/jsx/jsx-runtime";
import { MenuIcon } from "./pages/icons.tsx";

export type PanelPage = "releases" | "approvals" | "logs" | "variables" | "backups";

const LINKS: Array<[PanelPage, string, string]> = [
  ["releases", "/_obrador/", "Overview"],
  ["approvals", "/_obrador/approvals", "Approvals"],
  ["logs", "/_obrador/logs", "Logs"],
  ["variables", "/_obrador/env", "Variables"],
  ["backups", "/_obrador/backups", "Backups"],
];

type NavigationProps = { current: PanelPage; pendingCount: number };

// The links to the pages of the panel. A wide window shows them in the bar. A narrow one shows
// the button instead, which opens the same links as a popover, so the menu needs no script. The
// button repeats the number of waiting approvals, because the closed menu hides it.
export function Navigation({ current, pendingCount }: NavigationProps): JSX.Element {
  const count = pendingCount > 0 ? <span class="count">{pendingCount}</span> : null;
  const buttonLabel = pendingCount > 0 ? `Menu, ${pendingCount} awaiting approval` : "Menu";

  return (
    <nav class="navigation" aria-label="Panel">
      <button
        type="button"
        class="menu-button"
        popovertarget="panel-menu"
        aria-controls="panel-menu"
        aria-label={buttonLabel}
      >
        <MenuIcon />
        {count}
      </button>
      <div id="panel-menu" class="panel-menu" popover="auto">
        {LINKS.map(([page, href, label]) => (
          <a href={href} aria-current={page === current ? "page" : undefined}>
            {label}
            {page === "approvals" ? count : null}
          </a>
        ))}
      </div>
    </nav>
  );
}
