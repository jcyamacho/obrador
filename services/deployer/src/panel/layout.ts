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
  active: "Active",
  healthy: "Ready",
  failed: "Failed",
  pending: "Awaiting approval",
};

export function stateBadge(visual: Visual, label = LABELS[visual]): Html {
  return html`<span class="state state-${visual}">${MARKS[visual]}<span>${label}</span></span>`;
}

const STYLES = new Html(`
:root {
  color-scheme: light dark;
  --bg: #f4f5f7; --surface: #ffffff; --text: #16191d; --muted: #5c6570; --line: #d9dde3;
  --active: #12703a; --active-bg: #e4f4ea;
  --healthy: #3d5a80; --healthy-bg: #edf1f6;
  --failed: #b3261e; --failed-bg: #fbe9e7;
  --pending: #8a5a00; --pending-bg: #fdf1d3;
  --accent: #1f4fd8;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0f1216; --surface: #181c22; --text: #e8eaed; --muted: #9aa3ad; --line: #2c333c;
    --active: #4cc27a; --active-bg: #12301f;
    --healthy: #8fb0dc; --healthy-bg: #1b2531;
    --failed: #ff8a80; --failed-bg: #3a1917;
    --pending: #f0b84a; --pending-bg: #352808;
    --accent: #8ab0ff;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.5 system-ui, sans-serif; }
a { color: var(--accent); }
header.top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 24px; padding: 12px 24px; background: var(--surface); border-bottom: 1px solid var(--line); }
header.top strong { font-size: 17px; letter-spacing: .02em; }
.places { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 24px; background: var(--bg); border-bottom: 1px solid var(--line); }
.places a { display: flex; flex-direction: column; padding: 4px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--text); text-decoration: none; line-height: 1.3; }
.places .place-name { font-weight: 700; font-size: 13px; }
.places .place-host { font: 12px ui-monospace, monospace; color: var(--muted); }
.places a[aria-current="true"] { border: 2px solid var(--text); box-shadow: inset 0 -4px 0 var(--text); }
nav { display: flex; flex-wrap: wrap; gap: 4px; }
nav a { padding: 6px 12px; border-radius: 6px; color: var(--text); text-decoration: none; }
nav a[aria-current="page"] { background: var(--text); color: var(--surface); font-weight: 600; }
nav .count { display: inline-block; min-width: 20px; margin-left: 6px; padding: 0 6px; border-radius: 10px; background: var(--pending); color: var(--surface); font-size: 12px; font-weight: 700; text-align: center; }
main { max-width: 1080px; margin: 0 auto; padding: 24px; }
h1 { margin: 0 0 16px; font-size: 22px; }
h2 { margin: 28px 0 10px; font-size: 16px; }
p.lead { margin: 0 0 16px; color: var(--muted); }
.warning { display: flex; gap: 12px; align-items: flex-start; margin: 0 0 12px; padding: 12px 16px; border: 2px solid var(--pending); border-radius: 8px; background: var(--pending-bg); font-weight: 600; }
.warning svg { flex: none; width: 22px; height: 22px; color: var(--pending); }
.mode { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin: 0 0 16px; border-radius: 8px; }
.mode svg { flex: none; }
.mode-text { flex: 1 1 280px; display: flex; flex-direction: column; }
.mode-text span { font-weight: 400; }
.mode form { margin: 0; }
.mode-auto { padding: 14px 16px; border: 2px solid var(--pending); background: var(--pending-bg); }
.mode-auto svg { width: 34px; height: 34px; color: var(--pending); }
.mode-auto strong { font-size: 17px; }
.mode-approve { padding: 8px 14px; border: 1px solid var(--line); border-left: 8px solid var(--active); background: var(--surface); }
.mode-approve svg { width: 24px; height: 24px; color: var(--active); }
.mode-approve .mode-text span { color: var(--muted); font-size: 13px; }
details.confirm summary { display: inline-block; padding: 5px 12px; border: 1px solid var(--line); border-radius: 6px; font-weight: 600; font-size: 13px; cursor: pointer; list-style: none; }
details.confirm summary::-webkit-details-marker { display: none; }
details.confirm[open] { flex: 1 1 100%; padding: 12px 14px; border: 2px solid var(--failed); border-radius: 8px; background: var(--failed-bg); }
details.confirm[open] summary { border: 0; padding: 0; margin-bottom: 6px; }
details.confirm p { margin: 0 0 10px; }
.start { margin: 0 0 20px; padding: 16px 20px; border: 2px solid var(--accent); border-radius: 10px; background: var(--surface); }
.start-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 16px; margin: 0 0 4px; }
.start-head h2 { margin: 0; font-size: 18px; }
.start-head .progress { color: var(--muted); font-size: 13px; }
.start-head form { margin-left: auto; }
.steps { margin: 12px 0 0; padding: 0; list-style: none; }
.step { display: grid; grid-template-columns: 30px 1fr; gap: 2px 12px; padding: 10px 0; border-top: 1px solid var(--line); }
.step .step-mark { grid-row: 1 / span 2; width: 26px; height: 26px; }
.step-title { font-weight: 700; }
.step-body { grid-column: 2; }
.step-body p { margin: 2px 0 8px; }
.step-done .step-mark { color: var(--active); }
.step-done .step-title { color: var(--muted); font-weight: 500; text-decoration: line-through; }
.step-done .step-body { color: var(--muted); font-size: 13px; }
.step-pending .step-mark { color: var(--pending); }
.choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; }
.choice { padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; }
.choice p { margin: 0 0 8px; font-size: 13px; }
button.link { padding: 0; border: 0; background: none; color: var(--accent); font-weight: 400; text-decoration: underline; }
.show-start { margin: 0 0 12px; text-align: right; font-size: 13px; }
.notice { margin: 0 0 16px; padding: 12px 16px; border-radius: 8px; border-left: 6px solid var(--active); background: var(--active-bg); }
.notice.error { border-left-color: var(--failed); background: var(--failed-bg); }
.card { margin: 0 0 16px; padding: 16px 20px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
.hero { display: flex; flex-wrap: wrap; gap: 12px 32px; align-items: center; border-left: 8px solid var(--active); }
.hero.none { border-left-color: var(--failed); }
.hero .id { font: 600 20px/1.2 ui-monospace, monospace; }
.facts { display: flex; flex-wrap: wrap; gap: 4px 28px; margin: 0; color: var(--muted); }
.facts div { display: flex; gap: 6px; }
.facts dt { font-weight: 600; }
.facts dd { margin: 0; color: var(--text); }
table { width: 100%; border-collapse: collapse; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
th, td { padding: 10px 14px; text-align: left; vertical-align: middle; border-bottom: 1px solid var(--line); }
th { font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
tr:last-child td { border-bottom: 0; }
tr.row-active td { background: var(--active-bg); font-weight: 600; }
tr.row-active td:first-child { box-shadow: inset 6px 0 0 var(--active); }
tr.row-failed td:first-child { box-shadow: inset 6px 0 0 var(--failed); }
tr.row-failed td { color: var(--muted); }
tr.row-healthy td:first-child { box-shadow: inset 2px 0 0 var(--healthy); }
code, .mono { font-family: ui-monospace, monospace; font-size: 13px; }
.state { display: inline-flex; align-items: center; gap: 8px; padding: 3px 10px 3px 6px; border-radius: 999px; font-size: 13px; font-weight: 700; white-space: nowrap; }
.state .mark { width: 18px; height: 18px; }
.state-active { color: var(--active); background: var(--active-bg); border: 2px solid var(--active); }
.state-healthy { color: var(--healthy); background: transparent; border: 1px solid var(--healthy); font-weight: 500; }
.state-failed { color: var(--failed); background: var(--failed-bg); border: 2px solid var(--failed); border-radius: 4px; }
.state-pending { color: var(--pending); background: var(--pending-bg); border: 2px dashed var(--pending); }
.detail { display: block; max-width: 44ch; color: var(--failed); font-size: 13px; font-weight: 400; }
form.inline { display: inline; }
button, .button { display: inline-block; padding: 6px 14px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--text); font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
button.primary { border-color: var(--active); background: var(--active); color: var(--surface); }
button.danger { border-color: var(--failed); color: var(--failed); }
input[type="text"], textarea, select { width: 100%; padding: 7px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--text); font: 13px ui-monospace, monospace; }
label { display: block; margin: 10px 0 4px; font-weight: 600; font-size: 13px; }
label.check { display: flex; gap: 8px; align-items: center; font-weight: 400; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.tabs { display: flex; gap: 4px; margin: 0 0 12px; }
.tabs a { padding: 6px 12px; border: 1px solid var(--line); border-radius: 6px; text-decoration: none; color: var(--text); }
.tabs a[aria-current="true"] { border-color: var(--text); font-weight: 700; }
pre { margin: 0; padding: 14px 16px; overflow: auto; max-height: 70vh; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); font: 12.5px/1.5 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
pre.diff { white-space: pre; overflow-wrap: normal; }
pre.diff span { display: block; }
pre.diff .add { color: var(--active); background: var(--active-bg); }
pre.diff .del { color: var(--failed); background: var(--failed-bg); }
pre.diff .hunk { color: var(--healthy); font-weight: 700; }
pre.diff .file { margin-top: 10px; font-weight: 700; border-top: 1px solid var(--line); }
.pending-card { border: 2px dashed var(--pending); }
.empty { padding: 24px; text-align: center; color: var(--muted); border: 1px dashed var(--line); border-radius: 10px; }
.link-box { padding: 12px 16px; border: 2px solid var(--accent); border-radius: 8px; overflow-wrap: anywhere; }
`);

const WARNING_ICON = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5L1.5 21h21z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9.5v5.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="18" r="1.3" fill="currentColor"/></svg>`;

const SHIELD_ICON = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.5 12l2.5 2.5 4.5-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const MODE_ACTION = "/_obrador/deploy-mode";

// The two modes differ in color, shape and weight, so the mode reads before any text does: a
// heavy amber block with a warning triangle for `auto`, a slim strip with a green shield for
// `approve`. Switching to `auto` removes a review step, so that control opens a confirmation
// inside the page first; it is a <details> element because some embedded browsers suppress
// script dialogs.
function deployModeBlock(mode: DeployMode): Html {
  if (mode === "auto") {
    return html`<section class="mode mode-auto" role="alert">${WARNING_ICON}
<div class="mode-text"><strong>Automatic publishing</strong><span>The agent publishes to production without a human reading the diff.</span></div>
<form method="post" action="${MODE_ACTION}"><input type="hidden" name="mode" value="approve"><button class="primary">Require approval</button></form>
</section>`;
  }

  return html`<section class="mode mode-approve">${SHIELD_ICON}
<div class="mode-text"><strong>Approval required</strong><span>Each deploy waits until an admin reads the diff.</span></div>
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
<nav class="places" aria-label="Parts of this installation">${places}</nav>
<header class="top"><strong>Obrador</strong><nav aria-label="Panel">${links}</nav></header>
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
