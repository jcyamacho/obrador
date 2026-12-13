import type { DeployMode } from "../state.ts";
import { Html, html } from "./html.ts";

export type Visual = "active" | "healthy" | "failed" | "pending";

export type Notice = { kind: "ok" | "error"; message: string };

// One part of the installation, as a link in the bar at the top of every page.
export type Place = { name: string; host: string; href: string; current: boolean };

export type Shell = {
  title: string;
  places: readonly Place[];
  deployMode: DeployMode;
  current: "releases" | "approvals" | "logs" | "variables" | "backups" | "pair";
  warnings: readonly string[];
  pendingCount: number;
  notice?: Notice | undefined;
  refreshSeconds?: number | undefined;
};

// Each state has its own color and its own shape, so it reads without the label and without
// color vision: filled disc with a ring (active), open ring (healthy), solid square with a cross
// (failed), dashed diamond (pending).
const MARKS: Record<Visual, Html> = {
  active: html`<svg class="mark" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10" cy="10" r="5" fill="currentColor"/></svg>`,
  healthy: html`<svg class="mark" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
  failed: html`<svg class="mark" viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="2" width="16" height="16" rx="2" fill="currentColor"/><path d="M6.5 6.5l7 7m0-7l-7 7" stroke="var(--surface)" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  pending: html`<svg class="mark" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5L18.5 10 10 18.5 1.5 10z" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3.2 2.4"/><circle cx="10" cy="10" r="2" fill="currentColor"/></svg>`,
};

const LABELS: Record<Visual, string> = {
  active: "Live",
  healthy: "Earlier",
  failed: "Failed",
  pending: "Awaiting approval",
};

export function stateBadge(visual: Visual, label = LABELS[visual]): Html {
  return html`<span class="state state-${visual}">${MARKS[visual]}<span>${label}</span></span>`;
}

const STYLES = new Html(`
:root {
  color-scheme: light;
  --table: #e8ebee; --paper: #ffffff; --ink: #15171a; --ink-2: #4a5058; --rule: #d3d8dd; --rule-soft: #e6e9ec;
  --cyan: #0a6a98; --cyan-tint: #e2f1f8;
  --magenta: #a8165b; --magenta-tint: #fbe7f0;
  --ok: #1b7340; --ok-tint: #e3f2e8;
  --void: #b02a1f; --void-tint: #fbe9e7;
  --caution: #f1c232; --caution-tint: #fff5d4;
  --surface: var(--paper);
  --radius: 6px;
  --shadow: 0 1px 2px rgb(21 23 26 / 6%), 0 4px 14px rgb(21 23 26 / 6%);
}
* { box-sizing: border-box; }
html { background: var(--table); }
body { margin: 0; color: var(--ink); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; }
::selection { background: var(--cyan-tint); color: var(--ink); }
a { color: var(--cyan); text-underline-offset: 3px; text-decoration-thickness: 1px; }
a:hover { text-decoration-thickness: 2px; }
:is(a, button, summary, input, textarea, select):focus-visible { outline: 2px solid var(--cyan); outline-offset: 2px; border-radius: var(--radius); }

.bar { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 28px; padding: 0 24px; background: var(--paper); border-bottom: 1px solid var(--rule); }
.brand { display: flex; align-items: center; gap: 10px; margin: 8px 0; padding: 6px 10px 6px 6px; border: 1px solid transparent; border-radius: var(--radius); background: none; color: var(--ink); font-weight: 700; font-size: 16px; letter-spacing: -0.01em; }
.brand:hover, .brand:focus-visible { border-color: var(--rule); background: var(--table); }
.brand svg { width: 22px; height: 22px; }
.brand .chevron { width: 14px; height: 14px; color: var(--ink-2); }
.switcher:popover-open { position: fixed; inset: 58px auto auto 18px; margin: 0; padding: 6px; min-width: 260px; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper); color: var(--ink); box-shadow: 0 2px 4px rgb(21 23 26 / 8%), 0 12px 32px rgb(21 23 26 / 14%); }
.switcher-label { margin: 4px 10px 6px; font-size: 12px; font-weight: 600; color: var(--ink-2); }
.tabs-main { display: flex; flex-wrap: wrap; gap: 2px; align-self: stretch; }
.tabs-main a { display: flex; align-items: center; gap: 6px; padding: 0 12px; color: var(--ink-2); font-size: 14px; font-weight: 500; text-decoration: none; border-bottom: 2px solid transparent; }
.tabs-main a:hover { color: var(--ink); }
.tabs-main a[aria-current="page"] { color: var(--ink); font-weight: 650; border-bottom-color: var(--ink); }
.count { min-width: 20px; padding: 0 6px; border-radius: 10px; background: var(--magenta); color: var(--paper); font-size: 12px; font-weight: 700; line-height: 20px; text-align: center; }
.places { display: grid; gap: 2px; }
.places a { display: grid; padding: 8px 10px; border-radius: var(--radius); color: var(--ink); text-decoration: none; line-height: 1.3; }
.places a:hover { background: var(--table); }
.places .place-name { font-size: 14px; font-weight: 650; }
.places .place-host { font-size: 12px; color: var(--ink-2); }
.places a[aria-current="true"] { background: var(--cyan-tint); }
.places a[aria-current="true"] .place-name::after { content: " · you are here"; font-weight: 500; color: var(--ink-2); }

main { max-width: 1040px; margin: 0 auto; padding: 28px 24px 64px; }
h1 { margin: 36px 0 14px; font-size: 22px; letter-spacing: -0.015em; line-height: 1.25; }
h2 { margin: 32px 0 10px; font-size: 16px; line-height: 1.3; }
main > h1:first-child, .mode + h1 { margin-top: 8px; }
p.lead { margin: 0 0 16px; color: var(--ink-2); }

.mode { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin: 0 0 20px; padding: 10px 12px 10px 14px; border: 1px solid var(--rule); border-radius: var(--radius); background: var(--paper); }
.mode-chip { display: inline-flex; align-items: center; gap: 8px; padding: 3px 10px; border-radius: 999px; font-size: 13px; font-weight: 700; white-space: nowrap; }
.mode-chip svg { width: 16px; height: 16px; }
.mode-auto { background: var(--caution-tint); border-color: #e7c55a; }
.mode-auto .mode-chip { background: var(--caution); color: var(--ink); }
.mode-approve .mode-chip { background: var(--ok-tint); color: var(--ok); border: 1px solid var(--ok); }
.mode-text { flex: 1 1 260px; color: var(--ink-2); font-size: 14px; }
.mode form { margin: 0; }

details.confirm summary { display: inline-block; padding: 6px 12px; border: 1px solid var(--rule); border-radius: var(--radius); background: var(--paper); font-size: 13px; font-weight: 600; cursor: pointer; list-style: none; }
details.confirm summary::-webkit-details-marker { display: none; }
details.confirm summary:hover { border-color: var(--ink-2); }
details.confirm[open] { flex: 1 1 100%; padding: 12px 14px; border: 1px solid var(--void); border-radius: var(--radius); background: var(--void-tint); }
details.confirm[open] summary { margin-bottom: 8px; padding: 0; border: 0; background: none; color: var(--void); }
details.confirm p { margin: 0 0 10px; }

.warning { display: flex; gap: 12px; align-items: flex-start; margin: 0 0 16px; padding: 12px 14px; border: 1px solid #e7c55a; border-radius: var(--radius); background: var(--caution-tint); font-weight: 600; }
.warning svg { flex: none; width: 20px; height: 20px; color: #8a6a00; }
.notice { margin: 0 0 16px; padding: 12px 14px; border: 1px solid var(--ok); border-radius: var(--radius); background: var(--ok-tint); }
.notice.error { border-color: var(--void); background: var(--void-tint); }

.start { margin: 0 0 8px; padding: 20px 22px 8px; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper); box-shadow: var(--shadow); }
.start-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; }
.start-head h2 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
.start-head .progress { color: var(--ink-2); font-size: 13px; }
.start-head form { margin-left: auto; }
.meter { display: flex; gap: 4px; margin: 12px 0 4px; }
.meter span { flex: 1; height: 4px; border-radius: 2px; background: var(--rule-soft); }
.meter span.on { background: var(--ok); }
.steps { margin: 8px 0 0; padding: 0; list-style: none; }
.step { display: grid; grid-template-columns: 28px 1fr; gap: 0 14px; padding: 14px 0; border-top: 1px solid var(--rule-soft); }
.step:first-child { border-top: 0; }
.step-mark { grid-row: 1 / span 2; width: 28px; height: 28px; }
.step-title { align-self: center; font-weight: 650; }
.step-body { grid-column: 2; color: var(--ink-2); font-size: 14px; }
.step-body p { margin: 4px 0 10px; }
.step-done .step-mark { color: var(--ok); }
.step-done .step-title { color: var(--ink-2); font-weight: 500; }
.step-done .step-body { font-size: 13px; }
.step-pending .step-mark { color: var(--magenta); }
.step-next { margin: 4px -22px; padding: 16px 22px; border: 0; background: #fdf0f5; }
.step-next + .step { border-top: 0; }
.step-next .step-body { color: var(--ink); }
.choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; margin: 6px 0 8px; }
.choice { padding: 12px 14px; border: 1px solid var(--rule); border-radius: var(--radius); background: var(--paper); }
.choice p { margin: 0 0 10px; font-size: 13px; color: var(--ink-2); }
.choice strong { color: var(--ink); }
button.link { padding: 0; border: 0; background: none; color: var(--cyan); font-weight: 500; font-size: 13px; text-decoration: underline; text-underline-offset: 3px; }
.show-start { margin: 0 0 8px; text-align: right; font-size: 13px; }

.card { margin: 0 0 16px; padding: 16px 20px; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper); }
.sheet-frame { margin: 4px 0 20px; padding: 14px; --mark: var(--ink-2);
  background:
    linear-gradient(var(--mark), var(--mark)) 0 14px / 10px 1px no-repeat,
    linear-gradient(var(--mark), var(--mark)) 14px 0 / 1px 10px no-repeat,
    linear-gradient(var(--mark), var(--mark)) 100% 14px / 10px 1px no-repeat,
    linear-gradient(var(--mark), var(--mark)) calc(100% - 14px) 0 / 1px 10px no-repeat,
    linear-gradient(var(--mark), var(--mark)) 0 calc(100% - 14px) / 10px 1px no-repeat,
    linear-gradient(var(--mark), var(--mark)) 14px 100% / 1px 10px no-repeat,
    linear-gradient(var(--mark), var(--mark)) 100% calc(100% - 14px) / 10px 1px no-repeat,
    linear-gradient(var(--mark), var(--mark)) calc(100% - 14px) 100% / 1px 10px no-repeat; }
.sheet { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 28px; padding: 22px 24px; background: var(--paper); box-shadow: var(--shadow); }
.sheet .stamp-big { transform: rotate(-4deg); }
.sheet-main { flex: 1 1 260px; }
.sheet-title { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em; }
.sheet-sub { margin: 2px 0 0; color: var(--ink-2); }
.sheet.none .sheet-title { color: var(--void); }
.facts { display: flex; flex-wrap: wrap; gap: 4px 28px; margin: 0 0 8px; color: var(--ink-2); font-size: 14px; }
.facts div { display: flex; gap: 6px; }
.facts dt { font-weight: 500; }
.facts dd { margin: 0; color: var(--ink); font-weight: 600; }

.stamp-big { display: inline-flex; align-items: center; gap: 8px; padding: 6px 14px; border: 2px solid currentColor; border-radius: 4px; outline: 1px solid currentColor; outline-offset: 2px; color: var(--ok); font-size: 15px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
.stamp-big.void { color: var(--void); }
.stamp-big svg { width: 18px; height: 18px; }

table { width: 100%; border-collapse: separate; border-spacing: 0; background: var(--paper); border: 1px solid var(--rule); border-radius: 10px; overflow: hidden; font-size: 14px; }
th, td { padding: 11px 14px; text-align: left; vertical-align: middle; border-bottom: 1px solid var(--rule-soft); }
th { background: #f6f7f8; font-size: 12px; font-weight: 600; color: var(--ink-2); }
tr:last-child td { border-bottom: 0; }
tr.row-active td { background: var(--ok-tint); }
tr.row-failed td { color: var(--ink-2); }
td time { white-space: nowrap; }
.row-actions { text-align: right; white-space: nowrap; }
.row-actions > * { margin-left: 12px; vertical-align: middle; }
.row-actions form { margin-left: 0; }
code, .mono { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 13px; }

.state { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px 2px 5px; border: 1px solid currentColor; border-radius: 4px; font-size: 12px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; white-space: nowrap; }
.state .mark { width: 15px; height: 15px; }
.state-active { color: var(--ok); background: var(--paper); }
.state-healthy { color: var(--ink-2); border-color: var(--rule); }
.state-failed { color: var(--void); background: var(--void-tint); }
.state-pending { color: var(--magenta); background: var(--magenta-tint); border-style: dashed; }
.detail { display: block; max-width: 48ch; margin-top: 2px; color: var(--void); font-size: 13px; }

form.inline { display: inline; }
button, .button { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: 1px solid var(--rule); border-radius: var(--radius); background: var(--paper); color: var(--ink); font: inherit; font-size: 14px; font-weight: 600; text-decoration: none; cursor: pointer; transition: border-color 150ms ease-out, background-color 150ms ease-out; }
button:hover, .button:hover { border-color: var(--ink-2); }
button.primary { border-color: var(--cyan); background: var(--cyan); color: var(--paper); }
button.primary:hover { background: #085a82; border-color: #085a82; }
button.danger { border-color: var(--void); color: var(--void); }
button.danger:hover { background: var(--void-tint); }
input[type="text"], textarea, select { width: 100%; padding: 8px 10px; border: 1px solid var(--rule); border-radius: var(--radius); background: var(--paper); color: var(--ink); font: 14px/1.4 ui-monospace, "SF Mono", Menlo, monospace; }
label { display: block; margin: 12px 0 4px; font-weight: 600; font-size: 13px; }
label.check { display: flex; gap: 8px; align-items: center; font-weight: 400; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.tabs { display: inline-flex; gap: 2px; margin: 0 0 14px; padding: 3px; border-radius: 8px; background: var(--rule-soft); }
.tabs a { padding: 5px 14px; border-radius: var(--radius); text-decoration: none; color: var(--ink-2); font-size: 14px; font-weight: 500; }
.tabs a[aria-current="true"] { background: var(--paper); color: var(--ink); font-weight: 650; box-shadow: 0 1px 2px rgb(21 23 26 / 10%); }
pre { margin: 0; padding: 14px 16px; overflow: auto; max-height: 70vh; border: 1px solid var(--rule); border-radius: 10px; background: #fbfbfc; font: 12.5px/1.55 ui-monospace, "SF Mono", Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
pre.diff { white-space: pre; overflow-wrap: normal; }
pre.diff span { display: block; }
pre.diff .add { color: var(--ok); background: var(--ok-tint); }
pre.diff .del { color: var(--void); background: var(--void-tint); }
pre.diff .hunk { color: var(--cyan); font-weight: 700; }
pre.diff .file { margin-top: 10px; padding-top: 6px; font-weight: 700; border-top: 1px solid var(--rule); }
.pending-card { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; border: 1px dashed var(--magenta); background: var(--magenta-tint); }
.empty { padding: 28px; text-align: center; color: var(--ink-2); border: 1px dashed var(--rule); border-radius: 10px; background: var(--paper); }
.link-box { padding: 12px 14px; border: 1px solid var(--cyan); border-radius: var(--radius); background: var(--cyan-tint); overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .bar { padding: 0 16px; }
  .switcher:popover-open { inset: 58px 16px auto 16px; min-width: 0; }
  .tabs-main { width: 100%; overflow-x: auto; }
  .tabs-main a { padding: 10px; }
  main { padding: 20px 16px 48px; }
  .step-next { margin: 4px -16px; padding: 14px 16px; }
  .start { padding: 16px 16px 6px; }
  table { display: block; overflow-x: auto; }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`);

const WARNING_ICON = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5L1.5 21h21z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9.5v5.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="18" r="1.3" fill="currentColor"/></svg>`;

const SHIELD_ICON = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.5 12l2.5 2.5 4.5-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// A printer's registration target: the panel is where proofs are checked before they print.
const BRAND_MARK = html`<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 1.5v21M1.5 12h21" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/></svg>`;

const CHEVRON = html`<svg class="chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const MODE_ACTION = "/_obrador/deploy-mode";

// One line on every page. The two modes differ in color and shape before any text: a yellow
// caution chip with a triangle for `auto`, a green outlined chip with a shield for `approve`.
// Switching to `auto` removes a review step, so that control opens a confirmation inside the
// page first; it is a <details> element because some embedded browsers suppress script dialogs.
function deployModeBlock(mode: DeployMode): Html {
  if (mode === "auto") {
    return html`<section class="mode mode-auto" aria-label="Publishing"><span class="mode-chip">${WARNING_ICON}Publishing automatically</span>
<span class="mode-text">The agent's changes go live without you reading them first.</span>
<form method="post" action="${MODE_ACTION}"><input type="hidden" name="mode" value="approve"><button class="primary">Require my approval</button></form>
</section>`;
  }

  return html`<section class="mode mode-approve" aria-label="Publishing"><span class="mode-chip">${SHIELD_ICON}Publishing after your approval</span>
<span class="mode-text">Each change waits until you read it and approve it.</span>
<details class="confirm"><summary>Switch to automatic publishing</summary>
<form method="post" action="${MODE_ACTION}"><input type="hidden" name="mode" value="auto"><input type="hidden" name="confirm" value="yes">
<p>The agent will publish to production without anyone reading the diff. Requests that are waiting now stay waiting until you approve or reject them.</p>
<button class="danger">Yes, publish without review</button></form>
</details>
</section>`;
}

const NAVIGATION: Array<[Shell["current"], string, string]> = [
  ["releases", "/_obrador/", "Releases"],
  ["approvals", "/_obrador/approvals", "Approvals"],
  ["logs", "/_obrador/logs", "Logs"],
  ["variables", "/_obrador/env", "Variables"],
  ["backups", "/_obrador/backups", "Backups"],
  ["pair", "/_obrador/pair", "Link this browser"],
];

export function page(shell: Shell, body: Html): Html {
  const links = NAVIGATION.map(([key, href, label]) => {
    const count = key === "approvals" && shell.pendingCount > 0;
    return html`<a href="${href}" ${key === shell.current ? html`aria-current="page"` : ""}>${label}${count ? html`<span class="count">${shell.pendingCount}</span>` : ""}</a>`;
  });
  const places = shell.places.map(
    (place) =>
      html`<a href="${place.href}" aria-current="${place.current ? "true" : "false"}"><span class="place-name">${place.name}</span><span class="place-host">${place.host}</span></a>`,
  );
  const warnings = shell.warnings.map(
    (warning) => html`<p class="warning" role="alert">${WARNING_ICON}<span>${warning}</span></p>`,
  );
  const refresh =
    shell.refreshSeconds === undefined
      ? ""
      : html`<meta http-equiv="refresh" content="${shell.refreshSeconds}">`;
  const notice =
    shell.notice === undefined
      ? ""
      : html`<p class="notice ${shell.notice.kind === "error" ? "error" : ""}" role="status">${shell.notice.message}</p>`;

  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
${refresh}
<title>${shell.title} · Obrador</title>
<style>${STYLES}</style>
</head>
<body>
<header class="bar"><button class="brand" popovertarget="switcher" aria-haspopup="true">${BRAND_MARK}Obrador${CHEVRON}</button><nav class="tabs-main" aria-label="Panel">${links}</nav></header>
<div class="switcher" id="switcher" popover><p class="switcher-label">Go to</p><nav class="places" aria-label="Parts of this installation">${places}</nav></div>
<main>
${deployModeBlock(shell.deployMode)}
${warnings}
${notice}
${body}
</main>
</body>
</html>`;
}

export function formatTime(iso: string): Html {
  const readable = `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  return html`<time datetime="${iso}">${readable}</time>`;
}
