import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import type { DeployMode } from "@/state.ts";
import BASE from "./base.css" with { type: "text" };
import { Favicon } from "./favicon.tsx";
import STYLES from "./layout.css" with { type: "text" };
import NAVIGATION_STYLES from "./navigation.css" with { type: "text" };
import { Navigation, type PanelPage } from "./navigation.tsx";
import MEMORY_STYLES from "./pages/memory.css" with { type: "text" };
import type { LogView } from "./pages/logs.tsx";
import type { OverviewData } from "./pages/overview.tsx";
import { PANEL_BUILD, PANEL_SCRIPT } from "./script.ts";
import { type PageState, pageTitle, STATE_ID, toScriptData } from "./state.ts";

export type Notice = { kind: "ok" | "error"; message: string };

// One part of the installation that an admin can open from the overview page.
export type Place = { name: string; host: string; href: string };

export type Shell = {
  title: string;
  // The name of the installation, in the bar and in the title of the browser tab.
  brand: string;
  deployMode: DeployMode;
  current: PanelPage;
  warnings: readonly string[];
  pendingCount: number;
  notice?: Notice | undefined;
  // Each one is set only on its own page, whose script keeps it current.
  overview?: OverviewData | undefined;
  logs?: LogView | undefined;
};

function WarningIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2.5L1.5 21h21z"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linejoin="round"
      />
      <path d="M12 9.5v5.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
      <circle cx="12" cy="18" r="1.3" fill="currentColor" />
    </svg>
  );
}

function ShieldIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linejoin="round"
      />
      <path
        d="M8.5 12l2.5 2.5 4.5-5"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

const MODE_ACTION = "/_obrador/deploy-mode";

// One chip in the bar of every page. The two modes differ in color and shape before any text: a
// solid amber chip with a triangle for `auto`, a green outlined chip with a shield for
// `approve`. The chip opens a menu with the control to change the mode. It is a <details>
// element, so it needs no script, and the menu hangs below the chip without moving the page.
// Switching to `auto` removes a review step: its button exists only inside the opened menu.
function DeployModeChip({ mode }: { mode: DeployMode }): JSX.Element {
  if (mode === "auto") {
    return (
      <section class="mode mode-auto" aria-label="Publishing">
        <details class="mode-menu">
          <summary class="mode-chip">
            <WarningIcon />
            <span class="mode-long">Publishing automatically</span>
            <span class="mode-short">Automatic</span>
          </summary>
          <div class="mode-panel">
            <p class="mode-title">The agent publishes without your review</p>
            <p>Its changes go live without you reading them first.</p>
            <form method="post" action={MODE_ACTION}>
              <input type="hidden" name="mode" value="approve" />
              <button class="primary">Require my approval</button>
            </form>
          </div>
        </details>
      </section>
    );
  }

  return (
    <section class="mode mode-approve" aria-label="Publishing">
      <details class="mode-menu">
        <summary class="mode-chip">
          <ShieldIcon />
          <span class="mode-long">Publishing after your approval</span>
          <span class="mode-short">By approval</span>
        </summary>
        <div class="mode-panel">
          <p class="mode-title">Each change waits for your approval</p>
          <p>
            If you switch to automatic publishing, the agent will publish to production without
            anyone reading the diff. Requests that are waiting now stay waiting until you approve or
            reject them.
          </p>
          <form method="post" action={MODE_ACTION}>
            <input type="hidden" name="mode" value="auto" />
            <input type="hidden" name="confirm" value="yes" />
            <button class="danger">Yes, publish without review</button>
          </form>
        </div>
      </details>
    </section>
  );
}

// The result of an action floats over the page, so the content below keeps its place. A success
// fades away by itself; an error stays until the admin leaves the page.
function Toast({ notice }: { notice: Notice }): JSX.Element {
  if (notice.kind === "error") {
    return (
      <p class="toast error" role="alert">
        {notice.message}
      </p>
    );
  }
  return (
    <p class="toast" role="status">
      {notice.message}
    </p>
  );
}

// The frame around every page of the panel: the bar, the warnings and the notice.
export function Page({ shell, children }: { shell: Shell; children: Child }): JSX.Element {
  const warnings = shell.warnings.map((warning) => (
    <p class="warning" role="alert">
      <WarningIcon />
      <span>{warning}</span>
    </p>
  ));

  const state: PageState = {
    build: PANEL_BUILD,
    title: shell.title,
    brand: shell.brand,
    waiting: shell.pendingCount,
    overview: shell.overview,
    logs: shell.logs,
  };

  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{pageTitle(shell.title, shell.brand, shell.pendingCount)}</title>
        <Favicon />
        {/* The stylesheet is a file of this code base. JSX would escape its quotes and its `>`. */}
        <style>
          {raw(BASE)}
          {raw(STYLES)}
          {raw(NAVIGATION_STYLES)}
          {raw(MEMORY_STYLES)}
        </style>
      </head>
      <body>
        <header class="bar">
          <span class="brand">{shell.brand}</span>
          <Navigation current={shell.current} pendingCount={shell.pendingCount} />
          <DeployModeChip mode={shell.deployMode} />
        </header>
        <main>
          {warnings}
          {children}
        </main>
        <div class="toasts">
          {shell.notice === undefined ? null : <Toast notice={shell.notice} />}
          <div id="waiting-alert" role="status"></div>
        </div>
        <script type="application/json" id={STATE_ID}>
          {raw(toScriptData(state))}
        </script>
        <script>{raw(PANEL_SCRIPT)}</script>
      </body>
    </html>
  );
}
