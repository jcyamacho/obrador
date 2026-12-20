import { Html, html } from "./html.ts";

const STYLES = new Html(`
:root { color-scheme: light dark; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: Canvas; color: CanvasText; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 34rem; padding: 2rem; text-align: center; }
svg { width: 72px; height: 72px; color: #b3261e; }
svg.calm { color: inherit; }
h1 { margin: 1rem 0 .5rem; font-size: 1.6rem; }
p { margin: 0 0 1.25rem; opacity: .8; }
a { display: inline-block; padding: .6rem 1.2rem; border: 2px solid currentColor; border-radius: 8px; color: inherit; font-weight: 600; text-decoration: none; }
`);

// Static on purpose: it must render when the app, the database and the agent are all down.
export function maintenancePage(agentHost: string): Html {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Under maintenance</title>
<style>${STYLES}</style>
</head>
<body>
<main>
<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 8l8 8m0-8l-8 8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
<h1>This site is under maintenance</h1>
<p>The app is not answering right now. It will be back shortly.</p>
<a href="//${agentHost}/">Open the agent</a>
</main>
</body>
</html>`;
}

// Shown on the agent host while an admin has stopped the agent. The panel shares that host, so
// the link is a path.
export function agentStoppedPage(): Html {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>The agent is stopped</title>
<style>${STYLES}</style>
</head>
<body>
<main>
<svg class="calm" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.5 8v8m5-8v8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
<h1>The agent is stopped</h1>
<p>An admin stopped the agent to free memory. Start it again from the panel.</p>
<a href="/_obrador/">Open the panel</a>
</main>
</body>
</html>`;
}
