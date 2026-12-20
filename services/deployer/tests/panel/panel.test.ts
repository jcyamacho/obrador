import assert from "node:assert/strict";
import { test } from "bun:test";
import type { Status } from "@/deployer.ts";
import type { Onboarding } from "@/onboarding.ts";
import { createPanelHandler, type PanelSettings } from "@/panel/handler.ts";
import { escapeHtml, html } from "@/panel/html.ts";
import { emptyStatus, fakeOperations, PROD_SECRET, SHA_A, SHA_B, SHA_C } from "../helpers.ts";

const TOKEN = "token-that-only-traefik-knows";

const settings: PanelSettings = {
  appHost: "app.example.com",
  agentHost: "agent.example.com",
  previewHost: "preview.example.com",
  agentGate: "session",
  tlsMode: "off",
  modelCredentialConfigured: false,
  proxyToken: TOKEN,
};

const ATTACK = `<script>alert("x")</script>`;

type RequestOptions = {
  method?: string;
  host?: string;
  origin?: string | null;
  body?: string;
  // The proxy token header. Defaults to the right token, as Traefik sends it; null sends none.
  token?: string | null;
};

function request(path: string, options: RequestOptions = {}): Request {
  const headers = new Headers({
    host: options.host ?? "agent.example.com",
    "x-auth-user-email": "admin@example.com",
    "content-type": "application/x-www-form-urlencoded",
  });
  const origin = options.origin === undefined ? "https://agent.example.com" : options.origin;
  if (options.method === "POST" && origin !== null) headers.set("origin", origin);
  const token = options.token === undefined ? TOKEN : options.token;
  if (token !== null) headers.set("x-obrador-proxy-token", token);

  return new Request(`http://agent.example.com${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.method === "POST" ? { body: options.body ?? "" } : {}),
  });
}

function statusWithReleases(): Status {
  return {
    ...emptyStatus(),
    active: {
      id: SHA_A,
      status: "active",
      createdAt: "2026-03-02T10:00:00.000Z",
      port: 5001,
      migrations: [],
    },
    releases: [
      {
        id: SHA_A,
        status: "active",
        createdAt: "2026-03-02T10:00:00.000Z",
        port: 5001,
        migrations: [],
      },
      {
        id: "seed",
        status: "healthy",
        createdAt: "2026-03-01T10:00:00.000Z",
        port: null,
        migrations: [],
      },
      {
        id: SHA_B,
        status: "failed",
        createdAt: "2026-03-03T10:00:00.000Z",
        port: null,
        migrations: [],
        failedStep: "check",
        error: ATTACK,
      },
    ],
    pending: [{ release: SHA_C, requestedAt: "2026-03-04T10:00:00.000Z", requestedBy: "agent" }],
  };
}

test("a POST without an Origin header is refused and changes nothing", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);

  const response = await handler(
    request("/_obrador/rollback", { method: "POST", origin: null, body: `release=${SHA_A}` }),
  );

  assert.equal(response.status, 403);
  assert.deepEqual(operations.calls, []);
});

test("a POST from another origin is refused and changes nothing", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const origins = [
    "https://evil.example",
    "https://app.example.com",
    "https://agent.example.com.evil.example",
    "null",
  ];

  for (const origin of origins) {
    const response = await handler(
      request("/_obrador/env/set", { method: "POST", origin, body: "env=prod&name=A&value=b" }),
    );
    assert.equal(response.status, 403, origin);
  }
  assert.deepEqual(operations.calls, []);
});

test("a POST from the agent host runs the action as the signed-in admin", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);

  const response = await handler(
    request("/_obrador/rollback", { method: "POST", body: `release=${SHA_A}` }),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(operations.calls, [{ name: "rollback", args: [SHA_A, "admin@example.com"] }]);
});

test("state-changing paths do nothing on GET", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);

  const paths = [
    "/rollback",
    "/approvals/approve",
    "/env/set",
    "/backups/restore",
    "/preview/stop",
    "/preview/start",
    "/agent/stop",
    "/agent/start",
  ];
  for (const path of paths) {
    const response = await handler(request(`/_obrador${path}?release=${SHA_A}&confirm=yes`));
    assert.equal(response.status, 404, path);
  }
  assert.deepEqual(operations.calls, []);
});

// What a local process can send to 127.0.0.1:4200 without going through Traefik: the right Host
// and Origin, a made-up admin header, and no token or a guessed one.
const WITHOUT_PROXY: Array<string | null> = [null, "", "guess", `${TOKEN}x`, TOKEN.slice(1)];

test("a GET that did not come through the proxy is refused without detail", async () => {
  const operations = fakeOperations({ status: statusWithReleases() });
  const handler = createPanelHandler(operations, settings);

  for (const token of WITHOUT_PROXY) {
    for (const path of ["/_obrador", "/_obrador/", "/_obrador/env", "/_obrador/logs?kind=deploy"]) {
      const response = await handler(request(path, { token }));
      const text = await response.text();

      assert.equal(response.status, 403, `${path} with token ${JSON.stringify(token)}`);
      assert.equal(text, "Forbidden.\n");
    }
  }
  assert.deepEqual(operations.calls, []);
});

test("a POST that did not come through the proxy is refused and changes nothing", async () => {
  const operations = fakeOperations({ status: statusWithReleases() });
  const handler = createPanelHandler(operations, settings);
  const actions: Array<[string, string]> = [
    ["/_obrador/approvals/approve", `release=${SHA_C}`],
    ["/_obrador/backups/restore", `name=pre-${SHA_A}.db.gz&confirm=yes`],
    ["/_obrador/env/set", "env=prod&name=A&value=b"],
    ["/_obrador/rollback", `release=${SHA_A}`],
    ["/_obrador/pair", ""],
  ];

  for (const token of WITHOUT_PROXY) {
    for (const [path, body] of actions) {
      const response = await handler(request(path, { method: "POST", body, token }));

      assert.equal(response.status, 403, `${path} with token ${JSON.stringify(token)}`);
    }
  }
  assert.deepEqual(operations.calls, []);
});

test("the token never appears in a page", async () => {
  const handler = createPanelHandler(fakeOperations({ status: statusWithReleases() }), settings);

  for (const path of ["/_obrador/", "/_obrador/env", "/_obrador/approvals", "/_obrador/pair"]) {
    const response = await handler(request(path));
    const text = await response.text();

    assert.equal(response.status, 200, path);
    assert.equal(text.includes(TOKEN), false, path);
  }
});

test("requests for another host get the maintenance page, never the panel", async () => {
  const operations = fakeOperations({ status: statusWithReleases() });
  const handler = createPanelHandler(operations, settings);

  const otherHost = await handler(request("/_obrador/env", { host: "app.example.com" }));
  const post = await handler(
    request("/_obrador/rollback", {
      method: "POST",
      host: "app.example.com",
      body: `release=${SHA_A}`,
    }),
  );
  // What Traefik's failover sends for the app host: the original path and no token.
  const viaFailover = await handler(request("/pricing", { host: "app.example.com", token: null }));
  const maintenance = await handler(
    request("/_maintenance", { host: "app.example.com", token: null }),
  );

  for (const response of [otherHost, post, viaFailover, maintenance]) {
    const text = await response.text();
    assert.equal(response.status, 503);
    assert.match(text, /under maintenance/);
    assert.match(text, /href="\/\/agent\.example\.com\/"/);
  }
  assert.deepEqual(operations.calls, []);
});

test("healthz answers 200 without the token", async () => {
  const handler = createPanelHandler(fakeOperations(), settings);

  const response = await handler(
    request("/_obrador/healthz", { host: "127.0.0.1:4200", token: null }),
  );

  assert.equal(response.status, 200);
});

test("each release state has its own shape and color class", async () => {
  const handler = createPanelHandler(fakeOperations({ status: statusWithReleases() }), settings);

  const response = await handler(request("/_obrador/"));
  const text = await response.text();

  for (const state of ["active", "healthy", "failed", "pending"]) {
    assert.match(text, new RegExp(`class="state state-${state}"`), state);
  }
  assert.match(text, /class="row-active"/);
  assert.match(text, /class="row-failed"/);
  const shapes = new Set(
    [...text.matchAll(/<svg class="mark"[^>]*>(.*?)<\/svg>/g)].map((match) => match[1]),
  );
  assert.equal(shapes.size, 4);
});

test("text from a deploy error is escaped", async () => {
  const handler = createPanelHandler(fakeOperations({ status: statusWithReleases() }), settings);

  const response = await handler(request("/_obrador/"));
  const text = await response.text();

  assert.equal(text.includes(ATTACK), false);
  assert.equal(text.includes(escapeHtml(ATTACK)), true);
});

test("log content is escaped", async () => {
  const handler = createPanelHandler(
    fakeOperations({ logLines: [ATTACK, "</pre><img src=x>"] }),
    settings,
  );

  const response = await handler(request("/_obrador/logs?kind=preview"));
  const text = await response.text();

  assert.equal(text.includes(ATTACK), false);
  assert.equal(text.includes("<img"), false);
  assert.equal(text.includes(escapeHtml(ATTACK)), true);
});

test("variable names and values are escaped, and production values are never sent", async () => {
  const operations = fakeOperations({
    devVariables: { DATABASE_URL: "file:/data/db/dev/app.db" },
    userVariables: { prod: { STRIPE_KEY: PROD_SECRET }, dev: { [ATTACK]: `"><b>${ATTACK}` } },
  });
  const handler = createPanelHandler(operations, settings);

  const response = await handler(request("/_obrador/env"));
  const text = await response.text();

  assert.equal(text.includes(ATTACK), false);
  assert.equal(text.includes("<b>"), false);
  assert.equal(text.includes(PROD_SECRET), false);
  assert.match(text, /STRIPE_KEY/);
});

test("a diff is escaped line by line", async () => {
  const operations = fakeOperations({ status: statusWithReleases() });
  operations.approvalDiff = async () => ({ text: `+${ATTACK}\n-old line\n`, truncated: true });
  const handler = createPanelHandler(operations, settings);

  const response = await handler(request("/_obrador/approvals"));
  const text = await response.text();

  assert.equal(text.includes(ATTACK), false);
  assert.match(text, /<span class="add">\+&lt;script&gt;/);
  assert.match(text, /This diff is cut off/);
});

test("approve and reject act on the posted release", async () => {
  const operations = fakeOperations({ status: statusWithReleases() });
  const handler = createPanelHandler(operations, settings);

  const approved = await handler(
    request("/_obrador/approvals/approve", { method: "POST", body: `release=${SHA_C}` }),
  );
  await handler(
    request("/_obrador/approvals/reject", { method: "POST", body: `release=${SHA_C}` }),
  );
  await handler(request("/_obrador/approvals/approve", { method: "POST", body: "release=../x" }));

  assert.equal(approved.status, 303);
  assert.deepEqual(operations.calls, [
    { name: "approve", args: [SHA_C, "admin@example.com"] },
    { name: "reject", args: [SHA_C, "admin@example.com"] },
  ]);
});

test("the preview is stopped and started from the home page", async () => {
  const running = fakeOperations();
  const stoppedStatus = emptyStatus();
  stoppedStatus.preview.state = "stopped";
  const stopped = fakeOperations({ status: stoppedStatus });

  const runningPage = await (
    await createPanelHandler(running, settings)(request("/_obrador"))
  ).text();
  const stoppedPage = await (
    await createPanelHandler(stopped, settings)(request("/_obrador"))
  ).text();
  await createPanelHandler(
    running,
    settings,
  )(request("/_obrador/preview/stop", { method: "POST" }));
  await createPanelHandler(
    stopped,
    settings,
  )(request("/_obrador/preview/start", { method: "POST" }));

  assert.match(runningPage, /action="\/_obrador\/preview\/stop"/);
  assert.doesNotMatch(runningPage, /action="\/_obrador\/preview\/start"/);
  assert.match(stoppedPage, /action="\/_obrador\/preview\/start"/);
  assert.doesNotMatch(stoppedPage, /action="\/_obrador\/preview\/stop"/);
  assert.deepEqual(running.calls.at(-1), { name: "stopPreview", args: ["admin@example.com"] });
  assert.deepEqual(stopped.calls.at(-1), { name: "startPreview", args: ["admin@example.com"] });
});

test("the agent is stopped and started from the home page", async () => {
  const running = fakeOperations();
  const stopped = fakeOperations({ status: { ...emptyStatus(), agent: "stopped" } });

  const runningPage = await (
    await createPanelHandler(running, settings)(request("/_obrador"))
  ).text();
  const stoppedPage = await (
    await createPanelHandler(stopped, settings)(request("/_obrador"))
  ).text();
  await createPanelHandler(running, settings)(request("/_obrador/agent/stop", { method: "POST" }));
  await createPanelHandler(stopped, settings)(request("/_obrador/agent/start", { method: "POST" }));

  assert.match(runningPage, /action="\/_obrador\/agent\/stop"/);
  assert.doesNotMatch(runningPage, /action="\/_obrador\/agent\/start"/);
  assert.match(stoppedPage, /action="\/_obrador\/agent\/start"/);
  assert.doesNotMatch(stoppedPage, /action="\/_obrador\/agent\/stop"/);
  assert.deepEqual(running.calls.at(-1), { name: "stopAgent", args: ["admin@example.com"] });
  assert.deepEqual(stopped.calls.at(-1), { name: "startAgent", args: ["admin@example.com"] });
});

test("the home page shows the agent and the preview as cards with their links and controls", async () => {
  const page = await (
    await createPanelHandler(fakeOperations(), settings)(request("/_obrador"))
  ).text();

  assert.match(
    page,
    /<a class="button primary" href="http:\/\/agent\.example\.com\/">Open the agent<\/a>/,
  );
  assert.match(page, /<a class="button" href="\/_obrador\/pair">Link this browser<\/a>/);
  assert.match(page, /href="http:\/\/preview\.example\.com\/">Open the preview<\/a>/);
  assert.match(page, /href="http:\/\/app\.example\.com\/">Open the website<\/a>/);
  // The pairing page is reached from the agent's card, not from a tab of its own.
  assert.doesNotMatch(page, /<nav class="tabs-main"[^>]*>.*Link this browser.*<\/nav>/s);
});

test("a stopped agent or preview offers only its start, and a stopped state of its own", async () => {
  const status = { ...emptyStatus(), agent: "stopped" as const };
  status.preview.state = "stopped";

  const page = await (
    await createPanelHandler(fakeOperations({ status }), settings)(request("/_obrador"))
  ).text();

  assert.equal(page.match(/class="state state-stopped"/g)?.length, 2);
  assert.equal(page.match(/class="part part-idle"/g)?.length, 2);
  assert.doesNotMatch(page, /Open the agent/);
  assert.doesNotMatch(page, /Open the preview/);
});

test("the home page shows the memory of each part when it is known, and none otherwise", async () => {
  const mebibyte = 1024 * 1024;
  const memory = {
    website: 50 * mebibyte,
    agent: 500 * mebibyte,
    preview: 250 * mebibyte,
    services: 200 * mebibyte,
  };

  const known = await (
    await createPanelHandler(fakeOperations({ memory }), settings)(request("/_obrador"))
  ).text();
  const unknown = await (
    await createPanelHandler(fakeOperations(), settings)(request("/_obrador"))
  ).text();

  assert.match(known, /Memory in use: 1000 MB/);
  assert.match(known, /Stopping the agent frees about 500 MB/);
  assert.match(known, /<strong>500 MB<\/strong>/);
  assert.match(known, /style="--share: 50%"/);
  assert.doesNotMatch(unknown, /Memory/);
});

test("without a preview host the preview card says that it is not set up", async () => {
  const status = emptyStatus();
  status.preview.enabled = false;

  const page = await (
    await createPanelHandler(fakeOperations({ status }), settings)(request("/_obrador"))
  ).text();

  assert.match(page, /Not set up/);
  assert.doesNotMatch(page, /action="\/_obrador\/preview\/(stop|start)"/);
});

test("the rest of the agent host says that the agent is stopped and links to the panel", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);

  // What Traefik sends while the agent is stopped: the original path and no panel token.
  const response = await handler(request("/some/thread", { token: null }));
  const text = await response.text();

  assert.equal(response.status, 503);
  assert.match(text, /The agent is stopped/);
  assert.match(text, /href="\/_obrador\/"/);
  assert.deepEqual(operations.calls, []);
});

test("a restore needs the confirmation box", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const name = `pre-${SHA_A}.db.gz`;

  await handler(request("/_obrador/backups/restore", { method: "POST", body: `name=${name}` }));
  assert.deepEqual(operations.calls, []);

  await handler(
    request("/_obrador/backups/restore", { method: "POST", body: `name=${name}&confirm=yes` }),
  );
  assert.deepEqual(operations.calls, [
    { name: "restoreBackup", args: [name, "admin@example.com"] },
  ]);
});

test("the pairing link is built for the agent host with the forwarded scheme", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const pairing = request("/_obrador/pair", { method: "POST" });
  pairing.headers.set("x-forwarded-proto", "https");

  const response = await handler(pairing);
  const text = await response.text();

  assert.deepEqual(operations.calls, [
    { name: "pairingLink", args: ["https://agent.example.com"] },
  ]);
  assert.match(text, /href="https:\/\/agent\.example\.com\/pair#token=abc"/);
});

async function pageInMode(
  deployMode: "auto" | "approve",
  path = "/_obrador/backups",
): Promise<string> {
  const operations = fakeOperations({ status: { ...emptyStatus(), deployMode } });
  const handler = createPanelHandler(operations, settings);
  const response = await handler(request(path));
  return response.text();
}

function modeBlock(page: string): string {
  return /<section class="mode [^"]*"[\s\S]*?<\/section>/.exec(page)?.[0] ?? "";
}

test("the two deploy modes look different: color class, shape and weight", async () => {
  const auto = modeBlock(await pageInMode("auto"));
  const approve = modeBlock(await pageInMode("approve"));

  assert.match(auto, /^<section class="mode mode-auto"/);
  assert.match(approve, /^<section class="mode mode-approve"/);

  const shape = (block: string) => /<svg[^>]*>(.*?)<\/svg>/.exec(block)?.[1];
  assert.ok(shape(auto) !== undefined && shape(approve) !== undefined);
  assert.notEqual(shape(auto), shape(approve));
});

test("in auto mode the chip's menu carries the control to require approval, on every page", async () => {
  for (const path of ["/_obrador/", "/_obrador/env", "/_obrador/backups", "/_obrador/logs"]) {
    const block = modeBlock(await pageInMode("auto", path));

    assert.match(block, /action="\/_obrador\/deploy-mode"/, path);
    assert.match(block, /name="mode" value="approve"/, path);
    assert.match(block, /<summary class="mode-chip">.*Publishing automatically<\/summary>/, path);
  }
});

test("in approve mode the switch to auto sits inside the chip's closed menu", async () => {
  const block = modeBlock(await pageInMode("approve"));

  const confirmation = /<div class="mode-panel">[\s\S]*<\/div>/.exec(block)?.[0] ?? "";
  assert.match(confirmation, /name="mode" value="auto"/);
  assert.match(confirmation, /name="confirm" value="yes"/);
  assert.match(confirmation, /<button class="danger">/);
  // The submit button exists only inside the menu, which is closed until the chip is opened.
  assert.match(block, /<details class="mode-menu"><summary/);
  assert.equal(block.replace(confirmation, "").includes("<button"), false);
  assert.equal(block.includes("onclick"), false);
});

test("no page tells the admin to set the DEPLOY_MODE variable", async () => {
  for (const mode of ["auto", "approve"] as const) {
    for (const path of ["/_obrador/", "/_obrador/approvals", "/_obrador/env"]) {
      const page = await pageInMode(mode, path);
      assert.equal(page.includes("DEPLOY_MODE"), false, `${mode} ${path}`);
    }
  }
});

test("switching to approve needs no confirmation; switching to auto needs one", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const post = (body: string) =>
    handler(request("/_obrador/deploy-mode", { method: "POST", body }));

  await post("mode=auto");
  await post("mode=auto&confirm=no");
  await post("mode=production");
  assert.deepEqual(operations.calls, []);

  await post("mode=approve");
  await post("mode=auto&confirm=yes");
  assert.deepEqual(operations.calls, [
    { name: "setDeployMode", args: ["approve", "admin@example.com"] },
    { name: "setDeployMode", args: ["auto", "admin@example.com"] },
  ]);
});

test("the deploy mode cannot be changed without the proxy token, from another origin or with GET", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const body = "mode=auto&confirm=yes";

  const noToken = await handler(
    request("/_obrador/deploy-mode", { method: "POST", body, token: null }),
  );
  const wrongToken = await handler(
    request("/_obrador/deploy-mode", { method: "POST", body, token: "guess" }),
  );
  const foreign = await handler(
    request("/_obrador/deploy-mode", { method: "POST", body, origin: "https://evil.example" }),
  );
  const noOrigin = await handler(
    request("/_obrador/deploy-mode", { method: "POST", body, origin: null }),
  );
  const get = await handler(request(`/_obrador/deploy-mode?${body}`));

  assert.deepEqual(
    [noToken.status, wrongToken.status, foreign.status, noOrigin.status, get.status],
    [403, 403, 403, 403, 404],
  );
  assert.deepEqual(operations.calls, []);
});

test("AGENT_GATE=pairing shows a warning; the session gate shows none", async () => {
  const pageWith = async (agentGate: "session" | "pairing") => {
    const handler = createPanelHandler(fakeOperations(), { ...settings, agentGate });
    const response = await handler(request("/_obrador/backups"));
    return response.text();
  };

  const session = await pageWith("session");
  const pairing = await pageWith("pairing");

  assert.equal(session.includes('class="warning"'), false);
  assert.match(pairing, /class="warning"[^>]*>.*AGENT_GATE=pairing/s);
});

test("the html tag escapes interpolated text and keeps nested markup", () => {
  const inner = html`<b>${"a & b"}</b>`;
  const outer = html`<p title="${'"quoted"'}">${inner}${["<i>", 3]}</p>`;

  assert.equal(outer.markup, '<p title="&quot;quoted&quot;"><b>a &amp; b</b>&lt;i&gt;3</p>');
});

// The links that open a part of the installation, from the overview page: name, host, address.
function openLinks(page: string): Array<[string, string, string]> {
  const link =
    /<a class="button primary" href="([^"]*)">Open the (website|agent|preview)<\/a>(?:<span class="host">([^<]*)<\/span>)?/g;
  return [...page.matchAll(link)].map((match) => [
    match[2] as string,
    match[1] as string,
    match[3] ?? "",
  ]);
}

async function overviewWith(
  overrides: Partial<PanelSettings>,
  forwardedProto: string | null,
): Promise<string> {
  const handler = createPanelHandler(fakeOperations(), { ...settings, ...overrides });
  const incoming = request("/_obrador/");
  if (forwardedProto !== null) incoming.headers.set("x-forwarded-proto", forwardedProto);
  const response = await handler(incoming);
  return response.text();
}

test("the overview opens the website, the agent and the preview, and names their hosts", async () => {
  const page = await overviewWith({}, "https");

  assert.deepEqual(openLinks(page), [
    ["website", "https://app.example.com/", "app.example.com"],
    ["agent", "https://agent.example.com/", ""],
    ["preview", "https://preview.example.com/", ""],
  ]);
  assert.match(page, /<p class="host">agent\.example\.com<\/p>/);
  assert.match(page, /<p class="host">preview\.example\.com<\/p>/);
  assert.equal(page.includes('target="_blank"'), false);
});

test("no page has a menu of places: the logo leads to the overview", async () => {
  for (const path of ["/_obrador/", "/_obrador/env", "/_obrador/backups"]) {
    const response = await createPanelHandler(fakeOperations(), settings)(request(path));
    const page = await response.text();

    assert.match(page, /<a class="brand" href="\/_obrador\/">/, path);
    assert.equal(page.includes("Go to"), false, path);
  }
});

test("the links use the scheme of the request", async () => {
  const hosts = { appHost: "app.localhost:8080", agentHost: "agent.localhost:8080" };
  const local = createPanelHandler(fakeOperations(), {
    ...settings,
    ...hosts,
    previewHost: undefined,
  });
  const localRequest = request("/_obrador/", { host: "agent.localhost:8080" });
  localRequest.headers.set("x-forwarded-proto", "http");
  const localResponse = await local(localRequest);
  const overHttp = await localResponse.text();
  const noHeader = await overviewWith({}, null);
  const noHeaderWithAcme = await overviewWith({ tlsMode: "acme" }, null);
  const oddHeader = await overviewWith({}, "javascript");

  assert.deepEqual(
    openLinks(overHttp).map(([, href]) => href),
    ["http://app.localhost:8080/", "http://agent.localhost:8080/"],
  );
  assert.equal(openLinks(noHeader)[0]?.[1], "http://app.example.com/");
  assert.equal(openLinks(noHeaderWithAcme)[0]?.[1], "https://app.example.com/");
  assert.equal(openLinks(oddHeader)[0]?.[1], "http://app.example.com/");
});

test("host names on the overview are escaped", async () => {
  const hostile = 'app.example.com"><script>alert(1)</script>';
  const page = await overviewWith({ appHost: hostile }, "https");

  assert.equal(page.includes("<script>"), false);
  assert.equal(page.includes(escapeHtml(hostile)), true);
});

const STEPS: Onboarding["steps"] = [
  { id: "password", title: "Change the initial password", done: true },
  { id: "pairing", title: "Link this browser to the agent", done: false },
  { id: "credential", title: "Give the agent a model credential", done: false },
  { id: "mode", title: "Choose how changes are published", done: false },
  { id: "first-change", title: "Make the first change", done: false },
];

async function homeWith(
  onboarding: Onboarding,
  overrides: Partial<PanelSettings> = {},
): Promise<string> {
  const handler = createPanelHandler(fakeOperations({ onboarding }), { ...settings, ...overrides });
  const response = await handler(request("/_obrador/"));
  return response.text();
}

function stepMarkup(page: string, id: number): string {
  const steps = [
    ...page.matchAll(/<li class="step step-(?:done|pending)(?: step-next)?">[\s\S]*?<\/li>/g),
  ];
  return steps[id]?.[0] ?? "";
}

test("done and pending steps differ in class and in shape", async () => {
  const page = await homeWith({ visible: true, steps: STEPS });

  const done = stepMarkup(page, 0);
  const pending = stepMarkup(page, 1);
  assert.match(done, /^<li class="step step-done">/);
  assert.match(pending, /^<li class="step step-pending( step-next)?">/);
  const shape = (step: string) => /<svg class="step-mark"[^>]*>(.*?)<\/svg>/.exec(step)?.[1];
  assert.ok(shape(done) !== undefined && shape(pending) !== undefined);
  assert.notEqual(shape(done), shape(pending));
  assert.match(page, /1 of 5 done/);
});

test("the getting started block carries each step's action inline", async () => {
  const page = await homeWith({ visible: true, steps: STEPS });

  assert.match(
    stepMarkup(page, 1),
    /action="\/_obrador\/pair"><input type="hidden" name="from" value="start">/,
  );
  assert.match(stepMarkup(page, 2), /action="\/_obrador\/start\/credential"/);
  const mode = stepMarkup(page, 3);
  assert.match(mode, /name="mode" value="approve"/);
  assert.match(
    mode,
    /<details class="confirm">[\s\S]*name="mode" value="auto"[\s\S]*name="confirm" value="yes"/,
  );
  const first = stepMarkup(page, 4);
  assert.match(first, /href="http:\/\/agent\.example\.com\/">Open the agent/);
  assert.match(first, /href="http:\/\/preview\.example\.com\/">Open the preview/);
  assert.match(page, /action="\/_obrador\/start\/hide"/);
});

test("without a preview host the first-change step links to the agent only", async () => {
  const page = await homeWith({ visible: true, steps: STEPS }, { previewHost: undefined });

  assert.equal(stepMarkup(page, 4).includes("Open the preview"), false);
});

test("with a configured credential the step asks for nothing", async () => {
  const steps = STEPS.map((step) => (step.id === "credential" ? { ...step, done: true } : step));
  const page = await homeWith({ visible: true, steps }, { modelCredentialConfigured: true });

  assert.equal(stepMarkup(page, 2).includes("<form"), false);
});

test("a hidden block leaves only a small control to show it again", async () => {
  const page = await homeWith({ visible: false, steps: STEPS });

  assert.equal(page.includes('class="start"'), false);
  assert.match(page, /action="\/_obrador\/start\/show"/);
});

test("the block is on the home page only", async () => {
  const handler = createPanelHandler(
    fakeOperations({ onboarding: { visible: true, steps: STEPS } }),
    settings,
  );
  const response = await handler(request("/_obrador/env"));
  const page = await response.text();

  assert.equal(page.includes('class="start"'), false);
});

test("a pairing link created from the block is shown inside its step", async () => {
  const operations = fakeOperations({ onboarding: { visible: true, steps: STEPS } });
  const handler = createPanelHandler(operations, settings);
  const incoming = request("/_obrador/pair", { method: "POST", body: "from=start" });
  incoming.headers.set("x-forwarded-proto", "https");

  const response = await handler(incoming);
  const page = await response.text();

  assert.match(stepMarkup(page, 1), /href="https:\/\/agent\.example\.com\/pair#token=abc"/);
  assert.match(page, /<h1>On your website<\/h1>/);
});

test("the getting started actions need the proxy token and the panel's origin", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const paths = ["/_obrador/start/hide", "/_obrador/start/show", "/_obrador/start/credential"];

  for (const path of paths) {
    const noToken = await handler(request(path, { method: "POST", token: null }));
    const wrongToken = await handler(request(path, { method: "POST", token: "guess" }));
    const foreign = await handler(
      request(path, { method: "POST", origin: "https://evil.example" }),
    );
    const get = await handler(request(path));
    assert.deepEqual(
      [noToken.status, wrongToken.status, foreign.status, get.status],
      [403, 403, 403, 404],
      path,
    );
  }
  assert.deepEqual(operations.calls, []);

  for (const path of paths) await handler(request(path, { method: "POST" }));
  assert.deepEqual(operations.calls, [
    { name: "setOnboardingVisibility", args: ["hidden", "admin@example.com"] },
    { name: "setOnboardingVisibility", args: ["shown", "admin@example.com"] },
    { name: "confirmModelCredential", args: ["admin@example.com"] },
  ]);
});

test("the home page shows the production image usage, and nothing when it is unknown", async () => {
  const home = async (mediaUsage: { images: number; bytes: number } | null) => {
    const handler = createPanelHandler(fakeOperations({ mediaUsage }), settings);
    const response = await handler(request("/_obrador/"));
    return response.text();
  };

  const used = await home({ images: 12, bytes: 5 * 1024 * 1024 });
  const one = await home({ images: 1, bytes: 0 });
  const empty = await home({ images: 0, bytes: 0 });
  const unknown = await home(null);

  assert.match(used, /<dt>Images<\/dt><dd>12 images, 5\.0 MB<\/dd>/);
  assert.match(one, /<dd>1 image, 0\.0 MB<\/dd>/);
  assert.match(empty, /<dd>0 images, 0\.0 MB<\/dd>/);
  assert.equal(unknown.includes("<dt>Images</dt>"), false);
  assert.match(unknown, /<dl class="facts">/);
});

test("the backups page says image files are not in backups", async () => {
  const handler = createPanelHandler(fakeOperations(), settings);
  const response = await handler(request("/_obrador/backups"));
  const page = await response.text();

  assert.match(page, /not the image files/);
  assert.match(page, /recovered for 30 days/);
});
