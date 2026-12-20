import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import type { DeployMode } from "@/state.ts";
import BASE from "./base.css" with { type: "text" };
import STYLES from "./layout.css" with { type: "text" };

export type Visual = "active" | "healthy" | "failed" | "pending" | "stopped";

export type Notice = { kind: "ok" | "error"; message: string };

// One part of the installation that an admin can open from the overview page.
export type Place = { name: string; host: string; href: string };

export type Shell = {
  title: string;
  deployMode: DeployMode;
  current: "releases" | "approvals" | "logs" | "variables" | "backups" | "pair";
  warnings: readonly string[];
  pendingCount: number;
  notice?: Notice | undefined;
  refreshSeconds?: number | undefined;
};

// Each state has its own color and its own shape, so it reads without the label and without
// color vision: filled disc with a ring (active), open ring (healthy), solid square with a cross
// (failed), dashed diamond (pending), open square (stopped).
const MARKS: Record<Visual, () => JSX.Element> = {
  active: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" stroke-width="2" />
      <circle cx="10" cy="10" r="5" fill="currentColor" />
    </svg>
  ),
  healthy: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="2" />
    </svg>
  ),
  failed: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="2" y="2" width="16" height="16" rx="2" fill="currentColor" />
      <path
        d="M6.5 6.5l7 7m0-7l-7 7"
        stroke="var(--surface)"
        stroke-width="2.2"
        stroke-linecap="round"
      />
    </svg>
  ),
  pending: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M10 1.5L18.5 10 10 18.5 1.5 10z"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-dasharray="3.2 2.4"
      />
      <circle cx="10" cy="10" r="2" fill="currentColor" />
    </svg>
  ),
  stopped: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="12"
        height="12"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
      />
    </svg>
  ),
};

const LABELS: Record<Visual, string> = {
  active: "Live",
  healthy: "Earlier",
  failed: "Failed",
  pending: "Awaiting approval",
  stopped: "Stopped",
};

export function StateBadge({ visual, label }: { visual: Visual; label?: string }): JSX.Element {
  const Mark = MARKS[visual];
  return (
    <span class={`state state-${visual}`}>
      <Mark />
      <span>{label ?? LABELS[visual]}</span>
    </span>
  );
}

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

// A printer's registration target: the panel is where proofs are checked before they print.
function BrandMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6" />
      <path d="M12 1.5v21M1.5 12h21" stroke="currentColor" stroke-width="1.6" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
    </svg>
  );
}

const MODE_ACTION = "/_obrador/deploy-mode";

// One chip in the bar of every page. The two modes differ in color and shape before any text: a
// yellow caution chip with a triangle for `auto`, a green outlined chip with a shield for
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
            Publishing automatically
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
          Publishing after your approval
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

const NAVIGATION: Array<[Shell["current"], string, string]> = [
  ["releases", "/_obrador/", "Overview"],
  ["approvals", "/_obrador/approvals", "Approvals"],
  ["logs", "/_obrador/logs", "Logs"],
  ["variables", "/_obrador/env", "Variables"],
  ["backups", "/_obrador/backups", "Backups"],
];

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
  const links = NAVIGATION.map(([key, href, label]) => {
    const count = key === "approvals" && shell.pendingCount > 0;
    return (
      <a href={href} aria-current={key === shell.current ? "page" : undefined}>
        {label}
        {count ? <span class="count">{shell.pendingCount}</span> : null}
      </a>
    );
  });
  const warnings = shell.warnings.map((warning) => (
    <p class="warning" role="alert">
      <WarningIcon />
      <span>{warning}</span>
    </p>
  ));

  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        {shell.refreshSeconds === undefined ? null : (
          <meta http-equiv="refresh" content={String(shell.refreshSeconds)} />
        )}
        <title>{shell.title} · Obrador</title>
        {/* The stylesheet is a file of this code base. JSX would escape its quotes and its `>`. */}
        <style>
          {raw(BASE)}
          {raw(STYLES)}
        </style>
      </head>
      <body>
        <header class="bar">
          <span class="brand">
            <BrandMark />
            Obrador
          </span>
          <nav class="tabs-main" aria-label="Panel">
            {links}
          </nav>
          <DeployModeChip mode={shell.deployMode} />
        </header>
        <main>
          {warnings}
          {children}
        </main>
        {shell.notice === undefined ? null : <Toast notice={shell.notice} />}
      </body>
    </html>
  );
}

export function Time({ iso }: { iso: string }): JSX.Element {
  const readable = `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  return <time datetime={iso}>{readable}</time>;
}
