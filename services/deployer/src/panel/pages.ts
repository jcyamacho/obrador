import { type AppEnv, RESERVED_NAMES, type Variables } from "@/app-env.ts";
import type { BackupInfo } from "@/db/backup.ts";
import type { MediaUsage } from "@/db/media.ts";
import type { EnvListing, LogKind, Status } from "@/deployer.ts";
import type { Diff } from "@/git/mirror.ts";
import { shortId } from "@/release-id.ts";
import type { Onboarding, Step } from "@/onboarding.ts";
import type { PartsMemory } from "@/process/memory.ts";
import type { DeployMode, PendingApproval, ReleaseRecord } from "@/state.ts";
import type { PairingResult } from "@/t3/pairing.ts";
import { type Html, html } from "./html.ts";
import { formatTime, type Place, stateBadge, type Visual } from "./layout.ts";

function postForm(action: string, fields: Record<string, string>, button: Html): Html {
  const inputs = Object.entries(fields).map(
    ([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`,
  );
  return html`<form class="inline" method="post" action="${action}">${inputs}${button}</form>`;
}

function releaseId(id: string): Html {
  return html`<code title="${id}">${shortId(id)}</code>`;
}

// The owner reads versions, not commit hashes: the image's own release has a name.
function versionName(id: string): Html {
  return id === "seed" ? html`Starting version` : html`Version ${releaseId(id)}`;
}

function releaseRow(release: ReleaseRecord): Html {
  const visual: Visual = release.status;
  const failure =
    release.status === "failed"
      ? html`<span class="detail">Failed at ${release.failedStep ?? "an unknown step"}: ${release.error ?? ""}</span>`
      : "";
  const rollback =
    release.status === "healthy"
      ? postForm(
          "/_obrador/rollback",
          { release: release.id },
          html`<button>Go back to this version</button>`,
        )
      : "";
  const releaseLog =
    release.status === "failed"
      ? ""
      : html`<a href="/_obrador/logs?kind=release&amp;release=${release.id}">Release log</a>`;

  return html`<tr class="row-${visual}">
<td>${stateBadge(visual)}</td>
<td>${versionName(release.id)}${failure}</td>
<td>${formatTime(release.createdAt)}</td>
<td class="row-actions">${rollback}<a href="/_obrador/logs?kind=deploy&amp;release=${release.id}">Build log</a> ${releaseLog}</td>
</tr>`;
}

// A filled disc with a check for a finished step, an open dashed ring for one still to do.
const STEP_MARKS = {
  done: html`<svg class="step-mark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="var(--surface)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

// An open ring with the step's number, so the order reads without the titles.
function pendingMark(position: number): Html {
  return html`<svg class="step-mark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" stroke-width="1.6"/><text x="12" y="16.2" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">${String(position)}</text></svg>`;
}

export type OnboardingContext = {
  places: readonly Place[];
  deployMode: DeployMode;
  modelCredentialConfigured: boolean;
  // The answer to a pairing link created from this block, shown inside its step.
  pairing: PairingResult | null;
};

function pairingOutcome(result: PairingResult | null): Html | string {
  if (result === null) return "";
  if (result.kind === "link") {
    return html`<p class="link-box"><a href="${result.url}">${result.url}</a></p><p>It works once. Open it in the browser you want to link.</p>`;
  }
  return html`<p>No link was recognized. This is what T3 Code printed:</p><pre>${result.output}</pre>`;
}

function stepBody(step: Step, context: OnboardingContext): Html | string {
  const place = (name: string) => context.places.find((entry) => entry.name === name);

  switch (step.id) {
    case "password":
      return "You are signed in with your own password.";
    case "pairing": {
      const label = step.done ? "Create another pairing link" : "Create pairing link";
      return html`<p>The agent asks every browser to pair once. Create a one-time link and open it in this browser.</p>
${postForm("/_obrador/pair", { from: "start" }, html`<button class="${step.done ? "" : "primary"}">${label}</button>`)}
${pairingOutcome(context.pairing)}`;
    }
    case "credential": {
      if (context.modelCredentialConfigured)
        return "The appliance was started with a model credential.";
      if (step.done) return "You confirmed that the agent is signed in to its model.";
      return html`<p>No credential was set for the appliance. Open the agent and sign in to Claude from its interface, then confirm here.</p>
${postForm("/_obrador/start/credential", {}, html`<button>I have signed in</button>`)}`;
    }
    case "mode": {
      const current = step.done
        ? html`<p>Current choice: ${context.deployMode === "auto" ? "publish without review" : "approval required"}. The control at the top of the page changes it.</p>`
        : "";
      return html`${current}<div class="choices">
<div class="choice"><p><strong>Require approval.</strong> Each deploy waits until you read the diff and approve it.</p>
${postForm("/_obrador/deploy-mode", { mode: "approve" }, html`<button class="primary">Require approval</button>`)}</div>
<div class="choice"><p><strong>Publish without review.</strong> The agent publishes as soon as it finishes a change.</p>
<details class="confirm"><summary>Publish without review</summary>
<form method="post" action="/_obrador/deploy-mode"><input type="hidden" name="mode" value="auto"><input type="hidden" name="confirm" value="yes">
<p>Nobody reads the diff before it reaches production.</p>
<button class="danger">Yes, publish without review</button></form></details></div>
</div>`;
    }
    case "first-change": {
      const agent = place("Agent");
      const preview = place("Preview");
      return html`<p>Ask the agent for a change. It shows the change in the preview and publishes only when you ask it to.</p>
<div class="actions">${agent === undefined ? "" : html`<a class="button" href="${agent.href}">Open the agent</a>`}${preview === undefined ? "" : html`<a class="button" href="${preview.href}">Open the preview</a>`}</div>`;
    }
  }
}

export function onboardingBlock(onboarding: Onboarding, context: OnboardingContext): Html {
  if (!onboarding.visible) {
    return html`<p class="show-start">${postForm("/_obrador/start/show", {}, html`<button class="link">Show the getting started steps</button>`)}</p>`;
  }

  const done = onboarding.steps.filter((step) => step.done).length;
  const next = onboarding.steps.findIndex((step) => !step.done);
  const steps = onboarding.steps.map((step, index) => {
    const state = step.done ? "done" : "pending";
    const mark = step.done ? STEP_MARKS.done : pendingMark(index + 1);
    const nextClass = index === next ? " step-next" : "";
    return html`<li class="step step-${state}${nextClass}">${mark}<span class="step-title">${step.title}</span><div class="step-body">${stepBody(step, context)}</div></li>`;
  });
  const meter = onboarding.steps.map(
    (step) => html`<span class="${step.done ? "on" : ""}"></span>`,
  );

  return html`<section class="start" aria-label="Getting started">
<div class="start-head"><h2>Getting started</h2><span class="progress">${done} of ${onboarding.steps.length} done</span>${postForm("/_obrador/start/hide", {}, html`<button class="link">Hide</button>`)}</div>
<div class="meter" aria-hidden="true">${meter}</div>
<ol class="steps">${steps}</ol>
</section>`;
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function mediaUsageLine(usage: MediaUsage | null): Html | string {
  if (usage === null) return "";
  const images = usage.images === 1 ? "1 image" : `${usage.images} images`;
  return html`<div><dt>Images</dt><dd>${images}, ${megabytes(usage.bytes)}</dd></div>`;
}

function megabytesOf(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

type Part = "website" | "agent" | "preview" | "services";

// The memory of one part as a bar. Its length is the part's share of all the memory in use, so
// the bars of the cards compare with each other.
function usageLine(part: Part, memory: PartsMemory | null): Html | string {
  if (memory === null) return "";
  const total = memory.website + memory.agent + memory.preview + memory.services;
  const share = total === 0 ? 0 : Math.round((memory[part] / total) * 100);
  return html`<p class="usage of-${part}"><span>Memory</span><span class="usage-bar"><span style="--share: ${share}%"></span></span><strong>${megabytesOf(memory[part])}</strong></p>`;
}

const PART_NAMES: Array<[Part, string]> = [
  ["website", "Website"],
  ["agent", "Agent"],
  ["preview", "Preview"],
  ["services", "Obrador's services"],
];

function memoryBlock(memory: PartsMemory | null, agentRunning: boolean): Html | string {
  if (memory === null) return "";
  const total = memory.website + memory.agent + memory.preview + memory.services;
  const hint = agentRunning
    ? html`<span>Stopping the agent frees about ${megabytesOf(memory.agent)}.</span>`
    : "";
  const segments = PART_NAMES.map(
    ([part]) => html`<span class="of-${part}" style="--share: ${memory[part]}"></span>`,
  );
  const key = PART_NAMES.map(
    ([part, name]) => html`<li class="of-${part}">${name} ${megabytesOf(memory[part])}</li>`,
  );
  return html`<section class="memory" aria-label="Memory in use"><p class="memory-head"><strong>Memory in use: ${megabytesOf(total)}</strong>${hint}</p>
<div class="memory-bar" aria-hidden="true">${segments}</div>
<ul class="memory-key">${key}</ul></section>`;
}

function agentCard(status: Status, place: Place | undefined, memory: PartsMemory | null): Html {
  const host = place === undefined ? "" : html`<p class="host">${place.host}</p>`;

  if (status.agent === "stopped") {
    return html`<article class="part part-idle"><div class="part-head"><h2>Agent</h2>${stateBadge("stopped")}</div>
<p class="part-what">The agent is off. Start it to ask for changes.</p>${host}${usageLine("agent", memory)}
<div class="part-actions">${postForm("/_obrador/agent/start", {}, html`<button class="primary">Start the agent</button>`)}</div></article>`;
  }

  const open =
    place === undefined
      ? ""
      : html`<a class="button primary" href="${place.href}">Open the agent</a>`;
  return html`<article class="part"><div class="part-head"><h2>Agent</h2>${stateBadge("active", "Running")}</div>
<p class="part-what">Ask it for changes to your website.</p>${host}${usageLine("agent", memory)}
<div class="part-actions">${open}<a class="button" href="/_obrador/pair">Link this browser</a>
<details class="takeover"><summary><span class="when-closed">Stop</span><span class="when-open">Cancel</span></summary>
<form method="post" action="/_obrador/agent/stop"><p class="takeover-title">Stop the agent?</p>
<p>This ends the tasks that the agent is running and frees its memory. The agent stays off until you start it again.</p>
<button class="danger">Yes, stop the agent</button></form>
</details></div></article>`;
}

function previewCard(status: Status, place: Place | undefined, memory: PartsMemory | null): Html {
  const { preview } = status;
  const host = place === undefined ? "" : html`<p class="host">${place.host}</p>`;

  if (!preview.enabled) {
    return html`<article class="part part-idle"><div class="part-head"><h2>Preview</h2>${stateBadge("stopped", "Not set up")}</div>
<p class="part-what">This installation has no preview host, so changes cannot be seen before they are published.</p></article>`;
  }
  if (preview.state === "stopped") {
    return html`<article class="part part-idle"><div class="part-head"><h2>Preview</h2>${stateBadge("stopped")}</div>
<p class="part-what">The preview is off and refuses connections. Start it to see changes.</p>${host}${usageLine("preview", memory)}
<div class="part-actions">${postForm("/_obrador/preview/start", {}, html`<button class="primary">Start the preview</button>`)}</div></article>`;
  }

  const badge =
    preview.state === "sleeping"
      ? stateBadge("healthy", "Sleeping")
      : preview.state === "running"
        ? stateBadge("active", "Running")
        : preview.state === "waiting"
          ? stateBadge("failed", "Restarting")
          : stateBadge("pending", "Starting");
  const what =
    preview.state === "sleeping"
      ? "It holds no memory now and starts when someone opens it."
      : preview.state === "waiting"
        ? html`The dev server stopped and starts again shortly. <a href="/_obrador/logs?kind=preview">Read its log</a>.`
        : "See the agent's changes before they are published.";
  const open =
    place === undefined
      ? ""
      : html`<a class="button primary" href="${place.href}">Open the preview</a>`;
  return html`<article class="part"><div class="part-head"><h2>Preview</h2>${badge}</div>
<p class="part-what">${what}</p>${host}${usageLine("preview", memory)}
<div class="part-actions">${open}${postForm("/_obrador/preview/stop", {}, html`<button>Stop</button>`)}</div></article>`;
}

export type ReleasesView = {
  start?: Html | string;
  media?: MediaUsage | null;
  memory?: PartsMemory | null;
  places?: readonly Place[];
};

export function releasesPage(status: Status, view: ReleasesView = {}): Html {
  const { start = "", media = null, memory = null, places = [] } = view;
  const place = (name: string) => places.find((entry) => entry.name === name);
  const newestFirst = [...status.releases].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const active = status.active;
  const website = place("App");
  const openWebsite =
    website === undefined
      ? ""
      : html`<div class="sheet-open"><a class="button primary" href="${website.href}">Open the website</a><span class="host">${website.host}</span></div>`;

  // The live version is the signed sheet: framed by crop marks and stamped OK.
  const hero =
    active === null
      ? html`<div class="sheet-frame"><section class="sheet none"><span class="stamp-big void">Off</span><div class="sheet-main"><p class="sheet-title">Your website is not serving</p><p class="sheet-sub">Visitors see the maintenance page. Go back to a version that worked from the list below.</p></div>${openWebsite}</section></div>`
      : html`<div class="sheet-frame"><section class="sheet"><span class="stamp-big">Live</span><div class="sheet-main"><p class="sheet-title">${versionName(active.id)}</p><p class="sheet-sub">On your website since ${formatTime(active.createdAt)}</p>${usageLine("website", memory)}</div>${openWebsite}</section></div>`;

  const running =
    status.running === null
      ? ""
      : html`<p class="notice" role="status">A ${status.running.operation} started by ${status.running.by} is running. <a href="/_obrador/logs?kind=deploy">Follow the log</a>.</p>`;
  const pending =
    status.pending.length === 0
      ? ""
      : html`<section class="card pending-card">${stateBadge("pending", `${status.pending.length} awaiting approval`)} <a href="/_obrador/approvals">Review the diff</a></section>`;
  const lastDeploy =
    status.lastDeploy === null
      ? "never"
      : html`${releaseId(status.lastDeploy.release)} ${status.lastDeploy.status}`;

  const table =
    newestFirst.length === 0
      ? html`<p class="empty">No release yet.</p>`
      : html`<table><thead><tr><th>State</th><th>Version</th><th>Published</th><th></th></tr></thead><tbody>${newestFirst.map(releaseRow)}</tbody></table>`;

  return html`<h1>On your website</h1>
${hero}${running}${pending}
<section class="parts" aria-label="Agent and preview">${agentCard(status, place("Agent"), memory)}${previewCard(status, place("Preview"), memory)}</section>
${memoryBlock(memory, status.agent === "running")}
${start}<h2>All versions</h2>
<dl class="facts"><div><dt>Last publish</dt><dd>${lastDeploy}</dd></div>${mediaUsageLine(media)}</dl>
${table}`;
}

export type LogView = {
  kind: LogKind;
  release: string | null;
  lines: string[];
  message: string | null;
};

export function logsPage(view: LogView): Html {
  const tabs: Array<[LogKind, string]> = [
    ["deploy", "Deploy"],
    ["release", "Release"],
    ["preview", "Preview"],
  ];
  const tabLinks = tabs.map(([kind, label]) => {
    const query = view.release === null || kind === "preview" ? "" : `&release=${view.release}`;
    return html`<a href="/_obrador/logs?kind=${kind}${query}" aria-current="${kind === view.kind ? "true" : "false"}">${label}</a>`;
  });
  const subject = view.release === null ? "" : html` of ${releaseId(view.release)}`;
  const content =
    view.message !== null
      ? html`<p class="empty">${view.message}</p>`
      : view.lines.length === 0
        ? html`<p class="empty">This log is empty.</p>`
        : html`<pre>${view.lines.join("\n")}</pre>`;

  return html`<h1>Logs</h1>
<div class="tabs">${tabLinks}</div>
<p class="lead">${view.kind} log${subject}, newest lines last.</p>
${content}`;
}

function diffLine(line: string): Html {
  const kind = line.startsWith("diff --git")
    ? "file"
    : line.startsWith("@@")
      ? "hunk"
      : line.startsWith("+") && !line.startsWith("+++")
        ? "add"
        : line.startsWith("-") && !line.startsWith("---")
          ? "del"
          : "";
  return html`<span class="${kind}">${line === "" ? " " : line}</span>`;
}

export type ApprovalView = {
  pending: PendingApproval;
  diff: Diff | null;
  diffError: string | null;
};

function approvalCard(view: ApprovalView, activeId: string | null): Html {
  const { pending } = view;
  const base = activeId === null ? "the first commit" : shortId(activeId);
  const truncated =
    view.diff?.truncated === true
      ? html`<p class="warning" role="alert"><span>This diff is cut off. It does not show every change; review the commit in the workspace before approving.</span></p>`
      : "";
  const diff =
    view.diff === null
      ? html`<p class="notice error">The diff is not available: ${view.diffError ?? "unknown error"}</p>`
      : html`<pre class="diff">${view.diff.text.split("\n").map(diffLine)}</pre>`;

  return html`<section class="card pending-card">
${stateBadge("pending")} ${releaseId(pending.release)}
<dl class="facts"><div><dt>Requested by</dt><dd>${pending.requestedBy}</dd></div><div><dt>At</dt><dd>${formatTime(pending.requestedAt)}</dd></div><div><dt>Compared with</dt><dd>${base}</dd></div></dl>
<div class="actions">
${postForm("/_obrador/approvals/approve", { release: pending.release }, html`<button class="primary">Approve and deploy</button>`)}
${postForm("/_obrador/approvals/reject", { release: pending.release }, html`<button class="danger">Reject</button>`)}
</div>
<h2>Changes</h2>
${truncated}${diff}
</section>`;
}

export function approvalsPage(views: readonly ApprovalView[], activeId: string | null): Html {
  const body =
    views.length === 0
      ? html`<p class="empty">Nothing is waiting for approval.</p>`
      : views.map((view) => approvalCard(view, activeId));
  return html`<h1>Approvals</h1>
<p class="lead">While approval is required, a deploy waits here until an admin reads the diff. The control at the top of the page switches approval on and off.</p>
${body}`;
}

function systemRows(names: readonly string[], values: Variables | null): Html[] {
  return names
    .filter((name) => RESERVED_NAMES.includes(name))
    .map(
      (name) =>
        html`<tr><td><code>${name}</code></td><td>${values === null ? "set by Obrador" : html`<code>${values[name] ?? ""}</code>`}</td><td></td></tr>`,
    );
}

function userRows(kind: "prod" | "dev", variables: Variables): Html[] {
  return Object.keys(variables)
    .sort()
    .map((name) => {
      // Production values are write-only here: they are never sent back to a browser.
      const value = kind === "prod" ? "hidden" : html`<code>${variables[name] ?? ""}</code>`;
      const remove = postForm(
        "/_obrador/env/delete",
        { env: kind, name },
        html`<button class="danger">Delete</button>`,
      );
      return html`<tr><td><code>${name}</code></td><td>${value}</td><td>${remove}</td></tr>`;
    });
}

function variablesCard(kind: "prod" | "dev", system: Html[], user: Html[]): Html {
  const title = kind === "prod" ? "Production" : "Development";
  const lead =
    kind === "prod"
      ? "Used by the live release. The agent sees the names, never the values."
      : "Used by the preview and by builds. The agent can read these values.";

  return html`<section class="card">
<h2>${title}</h2>
<p class="lead">${lead}</p>
<table><thead><tr><th>Name</th><th>Value</th><th></th></tr></thead><tbody>${system}${user}</tbody></table>
<form method="post" action="/_obrador/env/set">
<input type="hidden" name="env" value="${kind}">
<label for="name-${kind}">Name</label>
<input id="name-${kind}" type="text" name="name" required pattern="[A-Za-z_][A-Za-z0-9_]*" autocomplete="off" spellcheck="false">
<label for="value-${kind}">Value</label>
<textarea id="value-${kind}" name="value" rows="2" autocomplete="off" spellcheck="false"></textarea>
<div class="actions"><button class="primary">Save ${title.toLowerCase()} variable</button></div>
</form>
</section>`;
}

export function variablesPage(listing: EnvListing, user: AppEnv, hasActive: boolean): Html {
  const prod = variablesCard(
    "prod",
    systemRows(listing.prod.names, null),
    userRows("prod", user.prod),
  );
  const devNames = Object.keys(listing.dev.variables);
  const dev = variablesCard(
    "dev",
    systemRows(devNames, listing.dev.variables),
    userRows("dev", user.dev),
  );
  const restart = hasActive
    ? html`<section class="card"><p class="lead">A production change reaches the live release when it starts again.</p>${postForm("/_obrador/release/restart", {}, html`<button>Restart the active release</button>`)}</section>`
    : "";

  return html`<h1>App variables</h1>
<div class="grid">${prod}${dev}</div>
${restart}`;
}

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function backupRow(backup: BackupInfo): Html {
  const restore = backup.restorable
    ? html`<form method="post" action="/_obrador/backups/restore">
<input type="hidden" name="name" value="${backup.name}">
<label class="check"><input type="checkbox" name="confirm" value="yes" required> Replace production data with this backup</label>
<button class="danger">Restore</button></form>`
    : "Not restorable from here";
  return html`<tr><td><code>${backup.name}</code></td><td>${formatTime(backup.modifiedAt)}</td><td>${size(backup.bytes)}</td><td>${restore}</td></tr>`;
}

export function backupsPage(backups: readonly BackupInfo[]): Html {
  const table =
    backups.length === 0
      ? html`<p class="empty">No backup yet. One is taken before each deploy with migrations, and once a day.</p>`
      : html`<table><thead><tr><th>Backup</th><th>Taken</th><th>Size</th><th>Restore into production</th></tr></thead><tbody>${backups.map(backupRow)}</tbody></table>`;

  return html`<h1>Backups</h1>
<p class="lead">A restore replaces the production database with the backup. Data written after the backup is lost. The release restarts.</p>
<p class="lead">Backups hold the image records, not the image files. A deleted image can be recovered for 30 days.</p>
${table}`;
}

export function pairingPage(result: PairingResult | null): Html {
  const outcome =
    result === null
      ? ""
      : result.kind === "link"
        ? html`<section class="card"><h2>Your link</h2><p class="link-box"><a href="${result.url}">${result.url}</a></p><p class="lead">It works once. Open it in the browser you want to link.</p></section>`
        : html`<section class="card"><h2>T3 Code answered</h2><p class="lead">No link was recognized in the answer. This is what T3 Code printed:</p><pre>${result.output}</pre></section>`;

  return html`<h1>Link this browser</h1>
<p class="lead">T3 Code asks every browser to pair once. This creates a one-time pairing link for the agent.</p>
${postForm("/_obrador/pair", {}, html`<button class="primary">Create pairing link</button>`)}
${outcome}`;
}

export function messagePage(title: string, message: string): Html {
  return html`<h1>${title}</h1><p class="lead">${message}</p>`;
}
