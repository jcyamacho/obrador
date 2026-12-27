import assert from "node:assert/strict";
import { test } from "bun:test";
import type { Status } from "@/deployer.ts";
import type { Onboarding } from "@/onboarding.ts";
import type { PanelSettings } from "@/panel/context.ts";
import { createPanelHandler as createHandler } from "@/panel/handler.ts";
import { PANEL_SCRIPT } from "@/panel/script.ts";
import type { LiveAnswer, PageState } from "@/panel/state.ts";
import {
  emptyStatus,
  type FakeOperations,
  fakeOperations,
  PROD_SECRET,
  SHA_A,
  SHA_B,
  SHA_C,
  TEST_ACCOUNTS,
  ZIP_BYTES,
} from "../helpers.ts";

const TOKEN = "token-that-only-traefik-knows";

const settings: PanelSettings = {
  appHost: "app.example.com",
  agentHost: "agent.example.com",
  previewHost: "preview.example.com",
  siteName: undefined,
  agentGate: "session",
  tlsMode: "off",
  modelCredentialConfigured: false,
  memoryByPart: true,
  proxyToken: TOKEN,
};

const ATTACK = `<script>alert("x")</script>`;
const ESCAPED_ATTACK = "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;";

// The panel without the code of its script. That code holds every text of the overview, so a check
// for a text would find it there also when the page does not show it.
function createPanelHandler(
  ...options: Parameters<typeof createHandler>
): (request: Request) => Promise<Response> {
  const handler = createHandler(...options);
  return async (incoming) => {
    const response = await handler(incoming);
    if (response.body === null) return response;

    const content = await response.text();
    return new Response(content.replace(PANEL_SCRIPT, ""), response);
  };
}

type RequestOptions = {
  method?: string;
  host?: string;
  origin?: string | null;
  body?: string;
  // The proxy token header. Defaults to the right token, as Traefik sends it; null sends none.
  token?: string | null;
  cookie?: string;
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
  if (options.cookie !== undefined) headers.set("cookie", options.cookie);

  return new Request(`http://agent.example.com${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.method === "POST" ? { body: options.body ?? "" } : {}),
  });
}

// The name and value of the cookie that an answer sets, as a browser sends them back.
function cookieOf(response: Response): string {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
}

// The request a browser makes after an action: it follows the redirect and sends the cookie.
function followed(response: Response): Request {
  const location = response.headers.get("location") ?? "";
  return request(location, { cookie: cookieOf(response) });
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

test("a POST that the browser marks as same-origin needs no Origin header", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const incoming = request("/_obrador/agent/stop", { method: "POST", origin: null });
  incoming.headers.set("sec-fetch-site", "same-origin");

  const response = await handler(incoming);

  assert.equal(response.status, 303);
  assert.deepEqual(operations.calls, [{ name: "stopAgent", args: ["admin@example.com"] }]);
});

test("the panel and the maintenance page carry their icon inline", async () => {
  const handler = createPanelHandler(fakeOperations(), settings);

  const panel = await (await handler(request("/_obrador/"))).text();
  const maintenance = await (await handler(request("/", { host: "app.example.com" }))).text();

  assert.match(panel, /<link rel="icon"[^>]* href="data:image\/svg\+xml,/);
  assert.match(maintenance, /<link rel="icon"[^>]* href="data:image\/svg\+xml,/);
});

test("every answer allows one script and no framing, and is not stored", async () => {
  const handler = createPanelHandler(fakeOperations(), settings);
  const answers = [
    await handler(request("/_obrador/")),
    await handler(request("/", { host: "app.example.com" })),
    await handler(request("/_obrador/agent/stop", { method: "POST" })),
    await handler(request("/_obrador/", { token: null })),
  ];

  for (const answer of answers) {
    const policy = answer.headers.get("content-security-policy") ?? "";
    assert.equal(
      policy.replace(/'sha256-[^']+'/, "<hash>"),
      "default-src 'none'; script-src <hash>; connect-src 'self'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
    assert.equal(answer.headers.get("x-frame-options"), "DENY");
    assert.equal(answer.headers.get("x-content-type-options"), "nosniff");
    assert.equal(answer.headers.get("referrer-policy"), "same-origin");
    assert.equal(answer.headers.get("cache-control"), "no-store");
    assert.equal(answer.headers.has("strict-transport-security"), false);
  }
});

test("the policy allows the script that every page carries", async () => {
  const handler = createHandler(fakeOperations(), settings);

  for (const path of ["/_obrador/", "/_obrador/env", "/_obrador/preview-accounts"]) {
    const response = await handler(request(path));
    const page = await response.text();
    const scripts = [...page.matchAll(/<script>(.*?)<\/script>/gs)];
    const [script] = scripts;
    const hash = new Bun.CryptoHasher("sha256").update(script?.[1] ?? "").digest("base64");

    assert.equal(scripts.length, 1, path);
    assert.ok(
      response.headers.get("content-security-policy")?.includes(`script-src 'sha256-${hash}';`),
      path,
    );
  }
});

test("a POST from the agent host runs the action as the signed-in admin", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);

  const response = await handler(
    request("/_obrador/rollback", { method: "POST", body: `release=${SHA_A}` }),
  );

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/_obrador/");
  assert.deepEqual(operations.calls, [{ name: "rollback", args: [SHA_A, "admin@example.com"] }]);
});

test("an action sends the browser to a page that shows the result once", async () => {
  const handler = createPanelHandler(fakeOperations(), settings);

  const answer = await handler(request("/_obrador/agent/stop", { method: "POST" }));
  const landing = await handler(followed(answer));
  const reloaded = await handler(request("/_obrador/"));

  assert.equal(answer.status, 303);
  assert.equal(answer.headers.get("location"), "/_obrador/");
  assert.match(answer.headers.get("set-cookie") ?? "", /Path=\/_obrador; HttpOnly; SameSite=Lax/);
  assert.match(await landing.text(), /stopAgent done/);
  assert.match(landing.headers.get("set-cookie") ?? "", /Max-Age=0/);
  assert.equal((await reloaded.text()).includes("stopAgent done"), false);
});

test("a notice that the panel did not sign is not shown", async () => {
  const handler = createPanelHandler(fakeOperations(), settings);
  const answer = await handler(request("/_obrador/agent/stop", { method: "POST" }));
  const forged = cookieOf(answer).replace("stopAgent", "anything");

  const page = await handler(request("/_obrador/", { cookie: forged }));

  assert.equal(page.status, 200);
  assert.equal((await page.text()).includes("anything done"), false);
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

  for (const path of ["/_obrador/", "/_obrador/env", "/_obrador/approvals", "/_obrador/backups"]) {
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
    assert.match(text, /href="\/\/agent\.example\.com\/_obrador\/"/);
  }
  assert.deepEqual(operations.calls, []);
});

test("an operation that fails becomes a 500 without details", async () => {
  const operations = fakeOperations();
  operations.backups = async () => {
    throw new Error("the disk is gone");
  };
  const handler = createPanelHandler(operations, settings);

  const response = await handler(request("/_obrador/backups"));
  const text = await response.text();

  assert.equal(response.status, 500);
  assert.equal(text.includes("the disk is gone"), false);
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
  assert.equal(text.includes(ESCAPED_ATTACK), true);
});

test("the logs page carries the log that its address names, and the live answer holds it too", async () => {
  const operations = fakeOperations({ logLines: ["one", ATTACK] });
  const handler = createPanelHandler(operations, settings);
  const query = `kind=release&release=${SHA_B}`;

  const page = await (await handler(request(`/_obrador/logs?${query}`))).text();
  const live: LiveAnswer = await (await handler(request(`/_obrador/live/logs?${query}`))).json();

  const logs = { kind: "release" as const, release: SHA_B, lines: ["one", ATTACK], message: null };
  assert.deepEqual(live.logs, logs);
  assert.deepEqual(pageState(page), { ...live, title: "Logs", brand: "Obrador" });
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
  assert.equal(text.includes(ESCAPED_ATTACK), true);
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
  operations.approvalDiff = async () => ({
    base: SHA_A,
    text: `+${ATTACK}\n-old line\n`,
    truncated: true,
  });
  const handler = createPanelHandler(operations, settings);

  const response = await handler(request("/_obrador/approvals"));
  const text = await response.text();

  assert.equal(text.includes(ATTACK), false);
  assert.match(text, /<span class="add">\+&lt;script&gt;/);
  assert.match(text, /This diff is cut off/);
});

test("an approval says when the code of the live version is missing from the comparison", async () => {
  const operations = fakeOperations({ status: statusWithReleases() });
  const handler = createPanelHandler(operations, settings);
  const page = async (base: string | null) => {
    operations.approvalDiff = async () => ({ base, text: "+line\n", truncated: false });
    const response = await handler(request("/_obrador/approvals"));
    return response.text();
  };

  const compared = await page(SHA_A);
  assert.match(compared, new RegExp(`<dd>${SHA_A.slice(0, 10)}</dd>`));
  assert.doesNotMatch(compared, /no copy of the code of the live version/);
  assert.match(await page(null), /no copy of the code of the live version/);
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
    /<a class="button primary" href="http:\/\/agent\.example\.com\/_obrador\/agent" target="_blank" rel="noopener" aria-label="Open the agent">/,
  );
  assert.match(page, /action="\/_obrador\/pair"><button aria-label="Link another device"><svg/);
  assert.match(page, /href="http:\/\/preview\.example\.com\/"[^>]* aria-label="Open the preview">/);
  assert.match(
    page,
    /href="http:\/\/app\.example\.com\/"[^>]*><svg.*?<\/svg>Open the website<\/a>/,
  );
});

test("a stopped agent or preview keeps its links switched off and offers only its start", async () => {
  const status = { ...emptyStatus(), agent: "stopped" as const };
  status.preview.state = "stopped";

  const page = await (
    await createPanelHandler(fakeOperations({ status }), settings)(request("/_obrador"))
  ).text();

  assert.equal(page.match(/class="state state-stopped"/g)?.length, 2);
  assert.equal(page.match(/class="part part-idle"/g)?.length, 2);
  assert.match(page, /<button type="button" disabled="" aria-label="Open the agent">/);
  assert.match(page, /<button type="button" disabled="" aria-label="Open the preview">/);
  assert.doesNotMatch(page, /href="http:\/\/(agent|preview)\.example\.com\//);
  assert.doesNotMatch(page, /action="\/_obrador\/pair"/);
  assert.match(page, /aria-label="Start the agent"/);
  assert.match(page, /aria-label="Start the preview"/);
});

test("in every state the control that turns a part on or off comes last in its card", async () => {
  const stopped = { ...emptyStatus(), agent: "stopped" as const };
  stopped.preview.state = "stopped";

  for (const status of [emptyStatus(), stopped]) {
    const handler = createPanelHandler(fakeOperations({ status }), settings);
    const page = await (await handler(request("/_obrador"))).text();
    const cards = [...page.matchAll(/<article class="part[^"]*">[\s\S]*?<\/article>/g)];

    assert.equal(cards.length, 2);
    for (const [card] of cards) {
      const actions = card.slice(card.indexOf('<div class="part-actions">'));
      assert.match(actions, /^<div class="part-actions">.*?Open/s);
      assert.match(
        actions,
        /<div class="part-power">.*?(Start|Stop).*?<\/div><\/div><\/article>$/s,
      );
    }
  }
});

// The state that a page carries for its script.
function pageState(html: string): PageState {
  const [, data = ""] =
    /<script type="application\/json" id="panel-state">(.*?)<\/script>/s.exec(html) ?? [];
  return JSON.parse(data);
}

test("the home page shows the memory figures, and the live answer holds newer ones", async () => {
  const mebibyte = 1024 * 1024;
  const memory = {
    website: 50 * mebibyte,
    agent: 500 * mebibyte,
    preview: 250 * mebibyte,
    services: 200 * mebibyte,
  };
  const handler = createPanelHandler(fakeOperations({ memory }), settings);

  const page = await (await handler(request("/_obrador"))).text();
  const live = await handler(request("/_obrador/live/overview"));

  assert.match(page, /Memory in use: 1000 MB/);
  assert.match(page, /Stopping the agent frees about 500 MB/);
  assert.match(page, /Agent 500 MB/);
  assert.equal(live.headers.get("cache-control"), "no-store");
  const answer: LiveAnswer = await live.json();
  assert.deepEqual(answer.overview?.memory, memory);
});

test("without figures for each part the home page has no memory block", async () => {
  const handler = createPanelHandler(fakeOperations(), { ...settings, memoryByPart: false });

  const page = await (await handler(request("/_obrador"))).text();
  const live = await handler(request("/_obrador/live/overview"));

  assert.doesNotMatch(page, /class="memory"/);
  const answer: LiveAnswer = await live.json();
  assert.equal(answer.overview?.memory, undefined);
});

test("a page carries the state that it shows, and the live answer has the same form", async () => {
  const status = statusWithReleases();
  const handler = createPanelHandler(fakeOperations({ status }), settings);

  const overview = await (await handler(request("/_obrador/"))).text();
  const variables = await (await handler(request("/_obrador/env"))).text();
  const live = await (await handler(request("/_obrador/live"))).json();
  const liveOverview = await (await handler(request("/_obrador/live/overview"))).json();

  assert.equal(overview.includes(ATTACK), false);
  assert.deepEqual(pageState(overview), { ...liveOverview, title: "Overview", brand: "Obrador" });
  assert.deepEqual(pageState(overview).overview?.status, status);
  assert.deepEqual(pageState(variables), { ...live, title: "Variables", brand: "Obrador" });
  assert.equal(live.waiting, 1);
});

test("the title of a page starts with the number of waiting approvals", async () => {
  const waiting = createPanelHandler(fakeOperations({ status: statusWithReleases() }), settings);
  const quiet = createPanelHandler(fakeOperations(), settings);

  assert.match(await (await waiting(request("/_obrador/env"))).text(), /<title>\(1\) Variables/);
  assert.match(await (await quiet(request("/_obrador/env"))).text(), /<title>Variables/);
});

test("the live answers leave a waiting notice and a pairing link for the page", async () => {
  const handler = createPanelHandler(fakeOperations(), settings);
  const stopped = await handler(request("/_obrador/agent/stop", { method: "POST" }));
  const paired = await handler(request("/_obrador/pair", { method: "POST" }));

  for (const answer of [stopped, paired]) {
    for (const path of ["/_obrador/live", "/_obrador/live/overview"]) {
      const live = await handler(request(path, { cookie: cookieOf(answer) }));
      assert.equal(live.headers.has("set-cookie"), false);
      assert.equal((await live.text()).includes("#token="), false);
    }
  }

  assert.match(await (await handler(followed(stopped))).text(), /stopAgent done/);
  assert.match(await (await handler(followed(paired))).text(), /#token=/);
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

  const response = await handler(followed(await handler(pairing)));
  const text = await response.text();

  assert.deepEqual(operations.calls, [
    { name: "pairingLink", args: ["https://agent.example.com"] },
  ]);
  assert.match(text, /href="https:\/\/agent\.example\.com\/pair#token=abc"/);
});

function agentCard(page: string): string {
  return /<article class="part[^"]*">[\s\S]*?<\/article>/.exec(page)?.[0] ?? "";
}

test("a pairing link created from the agent's card is shown in that card, on the overview", async () => {
  const operations = fakeOperations({ onboarding: { visible: true, steps: STEPS } });
  const handler = createPanelHandler(operations, settings);

  const answer = await handler(request("/_obrador/pair", { method: "POST" }));
  const response = await handler(followed(answer));
  const page = await response.text();
  const card = agentCard(page);

  assert.match(page, /<a href="\/_obrador\/" aria-current="page">Overview<\/a>/);
  assert.match(card, /<a href="http:\/\/agent\.example\.com\/pair#token=abc"/);
  assert.match(card, /class="button primary" href="http:\/\/agent\.example\.com\/_obrador\/agent"/);
  assert.match(card, /<a class="button" href="\/_obrador\/"[^>]*><svg.*?<\/svg>Close<\/a>/);
  assert.match(card, /action="\/_obrador\/agent\/stop"/);
});

test("a pairing request answers with a redirect, and the overview shows the link once", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);

  const answer = await handler(request("/_obrador/pair", { method: "POST" }));
  const landing = await handler(followed(answer));
  const reloaded = await handler(followed(answer));

  assert.equal(answer.status, 303);
  assert.equal(answer.headers.get("location"), "/_obrador/");
  assert.match(
    answer.headers.get("set-cookie") ?? "",
    /Path=\/_obrador; HttpOnly; SameSite=Strict/,
  );
  assert.match(await landing.text(), /#token=abc/);
  assert.match(landing.headers.get("set-cookie") ?? "", /Max-Age=0/);
  assert.equal((await reloaded.text()).includes("#token="), false);
  assert.equal(operations.calls.length, 1);
});

test("the answer to a pairing request does not hand the link to the browser's storage", async () => {
  const handler = createPanelHandler(fakeOperations(), settings);

  const answer = await handler(request("/_obrador/pair", { method: "POST" }));

  assert.doesNotMatch(decodeURIComponent(cookieOf(answer)), /token=|agent\.example\.com/);
});

test("an answer without a pairing link is shown escaped, and the card offers another try", async () => {
  const operations = fakeOperations();
  operations.pairingLink = async () => ({ kind: "raw", output: ATTACK });
  const handler = createPanelHandler(operations, settings);

  const answer = await handler(request("/_obrador/pair", { method: "POST" }));
  const response = await handler(followed(answer));
  const card = agentCard(await response.text());

  assert.equal(card.includes(ESCAPED_ATTACK), true);
  assert.equal(card.includes(ATTACK), false);
  assert.match(card, /action="\/_obrador\/pair"><button aria-label="Link another device">/);
});

test("opening the pairing address leads to the overview and creates no link", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);

  const response = await handler(request("/_obrador/pair"));

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/_obrador/");
  assert.deepEqual(operations.calls, []);
});

test("opening the agent redirects to the address that the deployer gives for this browser", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const opening = request("/_obrador/agent", { cookie: "t3_session=abc" });
  opening.headers.set("x-forwarded-proto", "https");

  const response = await handler(opening);

  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "https://agent.example.com/pair#token=abc");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(operations.calls, [
    { name: "openAgent", args: ["https://agent.example.com", "t3_session=abc"] },
  ]);
});

test("an agent that cannot be opened leads to the overview, which says why", async () => {
  const operations = fakeOperations();
  operations.openAgent = async () => ({ kind: "unavailable", message: `Not yet ${ATTACK}` });
  const handler = createPanelHandler(operations, settings);

  const answer = await handler(request("/_obrador/agent"));
  const page = await (await handler(followed(answer))).text();

  assert.equal(answer.headers.get("location"), "/_obrador/");
  assert.match(answer.headers.get("set-cookie") ?? "", /SameSite=Lax/);
  assert.match(page, /class="toast error"/);
  assert.equal(page.includes(`Not yet ${ESCAPED_ATTACK}`), true);
});

test("a request to open the agent that did not come through the proxy is refused", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);

  for (const token of WITHOUT_PROXY) {
    const response = await handler(request("/_obrador/agent", { token }));

    assert.equal(response.status, 403);
  }
  assert.deepEqual(operations.calls, []);
});

test("the code is downloaded as a file, and a waiting notice stays for the next page", async () => {
  const operations = fakeOperations();
  // Without the wrapper of these tests, which reads every answer as text.
  const handler = createHandler(operations, settings);
  const action = await handler(request("/_obrador/agent/stop", { method: "POST" }));

  const response = await handler(request("/_obrador/code", { cookie: cookieOf(action) }));
  const bytes = await response.bytes();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/zip");
  assert.equal(
    response.headers.get("content-disposition"),
    'attachment; filename="my-site-2026-06-01-aaaaaaaaaa.zip"',
  );
  assert.equal(response.headers.get("set-cookie"), null);
  assert.deepEqual(bytes, ZIP_BYTES);
  assert.deepEqual(operations.calls.at(-1), { name: "downloadCode", args: ["admin@example.com"] });
  const page = await (await handler(followed(action))).text();
  assert.match(page, /stopAgent done/);
});

test("code that cannot be downloaded leads to the overview, which says why", async () => {
  const operations = fakeOperations();
  operations.downloadCode = async () => ({ kind: "unavailable", message: `No main ${ATTACK}` });
  const handler = createPanelHandler(operations, settings);

  const answer = await handler(request("/_obrador/code"));
  const page = await (await handler(followed(answer))).text();

  assert.equal(answer.status, 303);
  assert.equal(answer.headers.get("location"), "/_obrador/");
  assert.match(page, /class="toast error"/);
  assert.equal(page.includes(`No main ${ESCAPED_ATTACK}`), true);
});

test("a request for the code that did not come through the proxy is refused", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);

  for (const token of WITHOUT_PROXY) {
    const response = await handler(request("/_obrador/code", { token }));

    assert.equal(response.status, 403);
  }
  assert.deepEqual(operations.calls, []);
});

test("the overview links to the code", async () => {
  const handler = createPanelHandler(fakeOperations(), settings);

  const page = await (await handler(request("/_obrador/"))).text();

  assert.match(page, /<a class="button" href="\/_obrador\/code"/);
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
    assert.match(block, /<summary class="mode-chip">.*Publishing automatically.*<\/summary>/, path);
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

test("a variable form reaches the deployer with clean fields, and only for a known environment", async () => {
  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const post = (path: string, body: string) => handler(request(path, { method: "POST", body }));

  const unknown = await post("/_obrador/env/set", "env=staging&name=A&value=b");
  await post("/_obrador/env/delete", "env=staging&name=A");
  await post("/_obrador/env/set", "env=dev&name=+A+&value=one%0D%0Atwo");
  await post("/_obrador/env/delete", "env=prod&name=A");

  const page = await handler(followed(unknown));
  assert.equal(unknown.headers.get("location"), "/_obrador/env");
  assert.match(await page.text(), /Choose the production or the development environment/);
  assert.deepEqual(operations.calls, [
    { name: "setVariable", args: ["dev", "A", "one\ntwo", "admin@example.com"] },
    { name: "deleteVariable", args: ["prod", "A", "admin@example.com"] },
  ]);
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

// The links that open a part of the installation, from the overview page: name and address.
function openLinks(page: string): Array<[string, string]> {
  const link =
    /<a class="button primary" href="([^"]*)" target="_blank" rel="noopener"(?: aria-label="Open the (agent|preview)")?><svg.*?<\/svg>(?:Open the (website))?.*?<\/a>/g;
  return [...page.matchAll(link)].map((match) => [
    match[2] ?? (match[3] as string),
    match[1] as string,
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
    ["website", "https://app.example.com/"],
    ["agent", "https://agent.example.com/_obrador/agent"],
    ["preview", "https://preview.example.com/"],
  ]);
  assert.match(page, /<p class="host">app\.example\.com<\/p>/);
  assert.match(page, /<p class="host">agent\.example\.com<\/p>/);
  assert.match(page, /<p class="host">preview\.example\.com<\/p>/);
});

test("every link that opens a part of the installation opens a new tab", async () => {
  const handler = createPanelHandler(
    fakeOperations({ onboarding: { visible: true, steps: STEPS } }),
    settings,
  );
  const page = await (await handler(request("/_obrador/"))).text();
  const outside = [...page.matchAll(/<a [^>]*href="https?:\/\/[^"]*"[^>]*>/g)].map(([tag]) => tag);

  assert.equal(outside.length, 6);
  for (const tag of outside) assert.match(tag, / target="_blank" rel="noopener"/, tag);
});

test("the bar and the browser tab show the name of the installation, or Obrador without one", async () => {
  const pageWith = async (siteName: string | undefined) => {
    const handler = createPanelHandler(fakeOperations(), { ...settings, siteName });
    const response = await handler(request("/_obrador/backups"));
    return response.text();
  };

  const named = await pageWith("Pan & Sal");
  assert.match(named, /<span class="brand">Pan &amp; Sal<\/span>/);
  assert.match(named, /<title>[^<]*Backups · Pan &amp; Sal<\/title>/);

  const unnamed = await pageWith(undefined);
  assert.match(unnamed, /<span class="brand">Obrador<\/span>/);
  assert.match(unnamed, /<title>[^<]*Backups · Obrador<\/title>/);
});

test("no page has a menu of places, and only the Overview tab leads to the overview", async () => {
  for (const path of ["/_obrador/", "/_obrador/env", "/_obrador/backups"]) {
    const response = await createPanelHandler(fakeOperations(), settings)(request(path));
    const page = await response.text();

    assert.match(page, /<span class="brand">/, path);
    assert.equal(page.split('href="/_obrador/"').length - 1, 1, path);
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
    ["http://app.localhost:8080/", "http://agent.localhost:8080/_obrador/agent"],
  );
  assert.equal(openLinks(noHeader)[0]?.[1], "http://app.example.com/");
  assert.equal(openLinks(noHeaderWithAcme)[0]?.[1], "https://app.example.com/");
  assert.equal(openLinks(oddHeader)[0]?.[1], "http://app.example.com/");
});

test("host names on the overview are escaped", async () => {
  const hostile = 'app.example.com"><script>alert(1)</script>';
  const page = await overviewWith({ appHost: hostile }, "https");

  assert.equal(page.includes("<script>alert(1)"), false);
  assert.equal(
    page.includes("app.example.com&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"),
    true,
  );
});

const STEPS: Onboarding["steps"] = [
  { id: "password", title: "Change the initial password", done: true },
  { id: "mode", title: "Choose how changes are published", done: false },
  { id: "pairing", title: "Open the agent", done: false },
  { id: "credential", title: "Give the agent a model credential", done: false },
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

function stepMarkup(page: string, id: Onboarding["steps"][number]["id"]): string {
  const steps = [
    ...page.matchAll(/<li class="step step-(?:done|pending)(?: step-next)?">[\s\S]*?<\/li>/g),
  ];
  const position = STEPS.findIndex((step) => step.id === id);
  return steps[position]?.[0] ?? "";
}

test("done and pending steps differ in class and in shape", async () => {
  const page = await homeWith({ visible: true, steps: STEPS });

  const done = stepMarkup(page, "password");
  const pending = stepMarkup(page, "pairing");
  assert.match(done, /^<li class="step step-done">/);
  assert.match(pending, /^<li class="step step-pending( step-next)?">/);
  const shape = (step: string) => /<svg class="step-mark"[^>]*>(.*?)<\/svg>/.exec(step)?.[1];
  assert.ok(shape(done) !== undefined && shape(pending) !== undefined);
  assert.notEqual(shape(done), shape(pending));
  assert.match(page, /1 of 5 done/);
});

async function modeStepWith(deployMode: "auto" | "approve", chosen: boolean): Promise<string> {
  const steps = STEPS.map((step) => (step.id === "mode" ? { ...step, done: chosen } : step));
  const status = { ...emptyStatus(), deployMode };
  const handler = createPanelHandler(
    fakeOperations({ status, onboarding: { visible: true, steps } }),
    settings,
  );
  const page = await (await handler(request("/_obrador/"))).text();
  return stepMarkup(page, "mode");
}

test("the mode in force is kept with one click and asks for no confirmation", async () => {
  const auto = await modeStepWith("auto", false);
  const approve = await modeStepWith("approve", false);

  assert.doesNotMatch(auto, /<details/);
  assert.match(
    auto,
    /class="choice choice-current">.*?Publish without review\..*?name="mode" value="auto".*?name="confirm" value="yes".*?Keep this choice/s,
  );
  assert.match(auto, /name="mode" value="approve".*?Require approval<\/button>/s);
  assert.match(
    approve,
    /class="choice choice-current">.*?Require approval\..*?name="mode" value="approve".*?Keep this choice/s,
  );
});

test("a mode that an admin chose is marked, without a control of its own", async () => {
  const step = await modeStepWith("auto", true);

  assert.match(step, /Current choice/);
  assert.doesNotMatch(step, /Keep this choice/);
  assert.doesNotMatch(step, /name="mode" value="auto"/);
});

test("switching to publishing without review asks first, inside its own choice", async () => {
  const step = await modeStepWith("approve", true);

  assert.match(
    step,
    /<details class="takeover">.*?name="mode" value="auto".*?name="confirm" value="yes".*?Publish without review\?.*?<\/details><\/div><\/div>/s,
  );
});

test("the getting started block carries each step's action inline", async () => {
  const page = await homeWith({ visible: true, steps: STEPS });

  assert.match(
    stepMarkup(page, "pairing"),
    /class="button primary" href="http:\/\/agent\.example\.com\/_obrador\/agent"/,
  );
  assert.match(stepMarkup(page, "credential"), /action="\/_obrador\/start\/credential"/);
  assert.match(stepMarkup(page, "mode"), /name="mode" value="approve"/);
  const first = stepMarkup(page, "first-change");
  assert.match(
    first,
    /href="http:\/\/agent\.example\.com\/_obrador\/agent"[^>]*><svg.*?<\/svg>Open the agent/,
  );
  assert.match(
    first,
    /href="http:\/\/preview\.example\.com\/"[^>]*><svg.*?<\/svg>Open the preview/,
  );
  assert.match(page, /action="\/_obrador\/start\/hide"/);
});

test("without a preview host the first-change step links to the agent only", async () => {
  const page = await homeWith({ visible: true, steps: STEPS }, { previewHost: undefined });

  assert.equal(stepMarkup(page, "first-change").includes("Open the preview"), false);
});

test("with a configured credential the step asks for nothing", async () => {
  const steps = STEPS.map((step) => (step.id === "credential" ? { ...step, done: true } : step));
  const page = await homeWith({ visible: true, steps }, { modelCredentialConfigured: true });

  assert.equal(stepMarkup(page, "credential").includes("<form"), false);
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

test("a running deploy can be cancelled from the overview; a restore cannot", async () => {
  const overviewWhile = async (operation: "deploy" | "restore") => {
    const running = { operation, by: "agent", since: "2026-06-01T12:00:00.000Z" };
    const operations = fakeOperations({ status: { ...emptyStatus(), running } });
    const response = await createPanelHandler(operations, settings)(request("/_obrador/"));
    return response.text();
  };
  assert.match(await overviewWhile("deploy"), /action="\/_obrador\/cancel"/);
  assert.doesNotMatch(await overviewWhile("restore"), /action="\/_obrador\/cancel"/);

  const operations = fakeOperations();
  const handler = createPanelHandler(operations, settings);
  const response = await handler(request("/_obrador/cancel", { method: "POST" }));
  assert.equal(response.headers.get("location"), "/_obrador/");
  assert.deepEqual(operations.calls, [{ name: "cancelRunning", args: ["admin@example.com"] }]);
});

test("a daily backup that failed shows on the overview and on the backups page", async () => {
  const pages = async (operations: FakeOperations) => {
    const handler = createPanelHandler(operations, settings);
    const overview = await (await handler(request("/_obrador/"))).text();
    const backups = await (await handler(request("/_obrador/backups"))).text();
    return [overview, backups];
  };

  const failure = { database: "auth" as const, message: "disk <full>" };
  for (const page of await pages(fakeOperations({ backupFailures: [failure] }))) {
    assert.match(page, /No backup of the sign-in accounts: disk &lt;full&gt;/);
  }
  for (const page of await pages(fakeOperations())) assert.doesNotMatch(page, /No backup of/);
});

test("the button of the compact menu opens the page links and tells how many approvals wait", async () => {
  const page = async (pending: Status["pending"]) => {
    const operations = fakeOperations({ status: { ...emptyStatus(), pending } });
    const response = await createPanelHandler(operations, settings)(request("/_obrador/backups"));
    return response.text();
  };
  const button = (html: string) =>
    /<button[^>]*class="menu-button".*?<\/button>/s.exec(html)?.[0] ?? "";

  const quiet = await page([]);
  const target = /popovertarget="([^"]+)"/.exec(button(quiet))?.[1];
  assert.ok(target !== undefined && quiet.includes(`<div id="${target}"`));
  assert.match(quiet, /<div id="[^"]+"[^>]* popover="auto">/);
  assert.doesNotMatch(button(quiet), /awaiting approval/);

  const requestedAt = "2026-06-01T12:00:00.000Z";
  const waiting = await page([{ release: SHA_A, requestedAt, requestedBy: "agent" }]);
  assert.match(button(waiting), />Menu<.*>1<span[^>]*> awaiting approval</s);
});

test("the preview's card leads to the test accounts in every state, and the page shows them", async () => {
  const states = ["running", "stopped"] as const;
  for (const state of states) {
    const status = emptyStatus();
    const preview = { ...status.preview, enabled: true, state };
    const operations = fakeOperations({ status: { ...status, preview } });
    const page = await (
      await createPanelHandler(operations, settings)(request("/_obrador"))
    ).text();
    assert.match(page, /href="\/_obrador\/preview-accounts"/, state);
  }

  const handler = createPanelHandler(fakeOperations(), settings);
  const response = await handler(request("/_obrador/preview-accounts"));
  const page = await response.text();
  assert.equal(response.headers.get("cache-control"), "no-store");
  const [, main = ""] = page.split("<main");
  assert.match(main, /<a class="back" href="\/_obrador\/">/);
  const copied = [...page.matchAll(/<dd data-copy="[^"]+"><code>([^<]+)<\/code><\/dd>/g)].map(
    ([, value]) => value,
  );
  assert.deepEqual(
    copied,
    TEST_ACCOUNTS.flatMap(({ email, password }) => [email, password]),
  );
});

test("the website is taken offline and put online from the home page", async () => {
  const online = fakeOperations({ status: statusWithReleases() });
  const offline = fakeOperations({ status: { ...statusWithReleases(), website: "offline" } });
  const onOnline = createPanelHandler(online, settings);
  const onOffline = createPanelHandler(offline, settings);

  const onlinePage = await (await onOnline(request("/_obrador"))).text();
  const offlinePage = await (await onOffline(request("/_obrador"))).text();
  await onOnline(request("/_obrador/website/offline", { method: "POST" }));
  await onOffline(request("/_obrador/website/online", { method: "POST" }));

  assert.match(onlinePage, /action="\/_obrador\/website\/offline"/);
  assert.doesNotMatch(onlinePage, /action="\/_obrador\/website\/online"/);
  assert.match(offlinePage, /action="\/_obrador\/website\/online"/);
  assert.doesNotMatch(offlinePage, /action="\/_obrador\/website\/offline"/);
  // Neither the card nor the list of versions calls a closed website live.
  assert.doesNotMatch(offlinePage, /state-active"><svg[^>]*>.*?<\/svg><span>Live</);
  assert.doesNotMatch(offlinePage, /href="http:\/\/app\.example\.com\//);
  assert.deepEqual(online.calls.at(-1), {
    name: "takeWebsiteOffline",
    args: ["admin@example.com"],
  });
  assert.deepEqual(offline.calls.at(-1), {
    name: "putWebsiteOnline",
    args: ["admin@example.com"],
  });
});

test("visitors of a website that is offline see that it is closed, not that it failed", async () => {
  const status = { ...statusWithReleases(), website: "offline" as const };
  const handler = createPanelHandler(fakeOperations({ status }), settings);

  const response = await handler(
    request("/_maintenance", { host: "app.example.com", token: null }),
  );
  const text = await response.text();

  assert.equal(response.status, 503);
  assert.match(text, /This site is closed for now/);
  assert.doesNotMatch(text, /under maintenance|not answering/);
  // The closed page does not lead visitors to the panel.
  assert.equal(text.includes("agent.example.com"), false);
});
