import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import { Favicon } from "./favicon.tsx";
import STYLES from "./maintenance.css" with { type: "text" };

function StaticPage({ title, children }: { title: string; children: Child }): JSX.Element {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{title}</title>
        <Favicon />
        <style>{raw(STYLES)}</style>
      </head>
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
}

// Static on purpose: it must render when the app, the database and the agent are all down. It
// links to the panel, not to the agent: the panel works when this browser is not paired with the
// agent, and leads to pairing.
export function maintenancePage(agentHost: string): JSX.Element {
  return (
    <StaticPage title="Under maintenance">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect
          x="2"
          y="2"
          width="20"
          height="20"
          rx="3"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        />
        <path
          d="M8 8l8 8m0-8l-8 8"
          stroke="currentColor"
          stroke-width="2.4"
          stroke-linecap="round"
        />
      </svg>
      <h1>This site is under maintenance</h1>
      <p>The app is not answering right now. It will be back shortly.</p>
      <a href={`//${agentHost}/_obrador/`}>Open the panel</a>
    </StaticPage>
  );
}

// Shown on the agent host while an admin has stopped the agent. The panel shares that host, so
// the link is a path.
export function agentStoppedPage(): JSX.Element {
  return (
    <StaticPage title="The agent is stopped">
      <svg class="calm" viewBox="0 0 24 24" aria-hidden="true">
        <rect
          x="2"
          y="2"
          width="20"
          height="20"
          rx="3"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        />
        <path d="M9.5 8v8m5-8v8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
      </svg>
      <h1>The agent is stopped</h1>
      <p>An admin stopped the agent to free memory. Start it again from the panel.</p>
      <a href="/_obrador/">Open the panel</a>
    </StaticPage>
  );
}
