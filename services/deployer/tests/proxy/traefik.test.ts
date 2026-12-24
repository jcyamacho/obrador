import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import {
  buildDynamicConfig,
  createProxy,
  type ProxyState,
  renderDynamicConfig,
} from "@/proxy/traefik.ts";
import { tempDir } from "../helpers.ts";

const base: ProxyState = {
  appHost: "app.example.com",
  agentHost: "agent.example.com",
  previewHost: "preview.example.com",
  agentGate: "session",
  tlsMode: "off",
  deployerPort: 4200,
  panelToken: "panel-token-value",
  activePort: 5007,
  agentStopped: false,
  websiteOffline: false,
};

test("an active release is served through a failover with a health check", () => {
  const { routers, services } = buildDynamicConfig(base).http;

  assert.equal(routers.app?.rule, "Host(`app.example.com`)");
  assert.equal(routers.app?.priority, 500);
  assert.equal(routers.app?.service, "app");
  assert.deepEqual(services.app, {
    failover: { service: "app-current", fallback: "maintenance" },
  });
  assert.deepEqual(services["app-current"], {
    loadBalancer: {
      servers: [{ url: "http://127.0.0.1:5007" }],
      healthCheck: { path: "/healthz", interval: "5s", timeout: "3s" },
    },
  });
  assert.deepEqual(services.maintenance, {
    loadBalancer: { servers: [{ url: "http://127.0.0.1:4200" }] },
  });
});

test("only the website is compressed, without its images and streams of events", () => {
  const { routers, middlewares } = buildDynamicConfig(base).http;
  const compressed = Object.entries(routers)
    .filter(([, router]) => router.middlewares?.includes("compress"))
    .map(([name]) => name);
  const types = JSON.stringify(middlewares.compress);

  assert.deepEqual(compressed, ["app"]);
  assert.match(types, /"text\/html".*"text\/css".*"text\/javascript"/);
  assert.doesNotMatch(types, /event-stream|image\/(png|jpeg|webp|avif)/);
});

test("without a release the app router goes straight to the maintenance page", () => {
  const { routers, services, middlewares } = buildDynamicConfig({ ...base, activePort: null }).http;

  assert.equal(routers.app?.service, "maintenance");
  assert.deepEqual(routers.app?.middlewares, ["maintenance-path"]);
  assert.deepEqual(middlewares["maintenance-path"], { replacePath: { path: "/_maintenance" } });
  assert.equal(services.app, undefined);
  assert.equal(services["app-current"], undefined);
});

test("the routers of the preview come before the ones that every host shares", () => {
  const { routers } = buildDynamicConfig(base).http;
  const byPriority = Object.entries(routers)
    .sort(([, a], [, b]) => b.priority - a.priority)
    .map(([name]) => name);

  assert.deepEqual(byPriority, [
    "auth-verify",
    "preview-enter",
    "preview-auth",
    "auth",
    "preview-media",
    "media",
    "panel",
    "agent",
    "preview",
    "app",
  ]);
});

test("the verify endpoint is only reachable from the machine itself", () => {
  const { routers, middlewares } = buildDynamicConfig(base).http;

  assert.equal(routers["auth-verify"]?.rule, "PathPrefix(`/_auth/verify`)");
  assert.deepEqual(routers["auth-verify"]?.middlewares, ["local-only"]);
  assert.deepEqual(middlewares["local-only"], { ipAllowList: { sourceRange: ["127.0.0.1/32"] } });
  assert.equal(routers.auth?.middlewares, undefined);
});

test("agent and panel are behind the admin check, the preview behind its pass, and none is indexed", () => {
  const { routers, middlewares } = buildDynamicConfig(base).http;

  assert.deepEqual(routers.agent?.middlewares, ["noindex", "admin-only"]);
  assert.deepEqual(routers.preview?.middlewares, ["noindex", "preview-pass"]);
  assert.deepEqual(routers.panel?.middlewares, ["noindex", "admin-only", "panel-proxy-token"]);
  assert.equal(routers.panel?.rule, "Host(`agent.example.com`) && PathPrefix(`/_obrador`)");
  assert.equal(routers.agent?.service, "t3code");
  assert.deepEqual(routers.app?.middlewares, ["compress"]);
  assert.deepEqual(middlewares.noindex, {
    headers: { customResponseHeaders: { "X-Robots-Tag": "noindex" } },
  });
});

test("AGENT_GATE=pairing removes the admin check from the agent only", () => {
  const { routers } = buildDynamicConfig({ ...base, agentGate: "pairing" }).http;

  assert.equal(routers.agent?.middlewares, undefined);
  assert.deepEqual(routers.panel?.middlewares, ["noindex", "admin-only", "panel-proxy-token"]);
  assert.deepEqual(routers.preview?.middlewares, ["noindex", "preview-pass"]);
});

test("without PREVIEW_HOST there is no preview router or service", () => {
  const { routers, services, middlewares } = buildDynamicConfig({
    ...base,
    previewHost: undefined,
  }).http;

  const names = Object.keys(routers).filter((name) => name.startsWith("preview"));
  assert.deepEqual(names, []);
  assert.equal(middlewares["preview-pass"], undefined);
  assert.equal(services.preview, undefined);
});

test("TLS_MODE=acme puts every router on websecure with the le resolver", () => {
  const { routers } = buildDynamicConfig({ ...base, tlsMode: "acme" }).http;

  for (const [name, router] of Object.entries(routers)) {
    assert.deepEqual(router.entryPoints, ["websecure"], name);
    assert.deepEqual(router.tls, { certResolver: "le" }, name);
  }
});

test("TLS_MODE=off adds no entry points or TLS settings", () => {
  const { routers } = buildDynamicConfig(base).http;

  for (const router of Object.values(routers)) {
    assert.equal(router.entryPoints, undefined);
    assert.equal(router.tls, undefined);
  }
});

test("forwardAuth trusts forwarded headers only when TLS ends at the platform", () => {
  const forwardAuth = {
    address: "http://127.0.0.1:4100/_auth/verify?role=admin",
    authResponseHeaders: ["X-Auth-User-Id", "X-Auth-User-Email", "X-Auth-User-Role"],
  };
  const preview = { address: "http://127.0.0.1:4100/_auth/verify/preview" };
  const off = buildDynamicConfig({ ...base, tlsMode: "off" }).http.middlewares;
  const acme = buildDynamicConfig({ ...base, tlsMode: "acme" }).http.middlewares;

  assert.deepEqual(off["admin-only"], {
    forwardAuth: { ...forwardAuth, trustForwardHeader: true },
  });
  assert.deepEqual(acme["admin-only"], { forwardAuth });
  assert.deepEqual(off["preview-pass"], { forwardAuth: { ...preview, trustForwardHeader: true } });
  assert.deepEqual(acme["preview-pass"], { forwardAuth: preview });
});

test("Host rules never contain a port", () => {
  const state = { ...base, appHost: "app.localhost:8080", agentHost: "agent.localhost:8080" };
  const { routers } = buildDynamicConfig(state).http;

  assert.equal(routers.app?.rule, "Host(`app.localhost`)");
  assert.equal(routers.agent?.rule, "Host(`agent.localhost`)");
});

test("the rendered file is YAML with the rules intact", () => {
  const text = renderDynamicConfig(base);

  assert.match(text, /^# Generated by the Obrador deployer/);
  assert.match(text, /rule: "Host\(`agent\.example\.com`\) && PathPrefix\(`\/_obrador`\)"/);
  assert.match(text, /url: http:\/\/127\.0\.0\.1:5007/);
  assert.doesNotMatch(text, /(^|\s)[&*][A-Za-z]/m);
  assert.deepEqual(Bun.YAML.parse(text), JSON.parse(JSON.stringify(buildDynamicConfig(base))));
});

test("only the panel router adds the proxy token, after the admin check, in every mode", () => {
  const modes: Array<[string, Partial<ProxyState>]> = [
    ["session", {}],
    ["pairing", { agentGate: "pairing" }],
    ["acme", { tlsMode: "acme" }],
    ["no preview", { previewHost: undefined }],
    ["no release", { activePort: null }],
  ];

  for (const [mode, change] of modes) {
    const { routers, middlewares } = buildDynamicConfig({ ...base, ...change }).http;

    assert.deepEqual(
      middlewares["panel-proxy-token"],
      { headers: { customRequestHeaders: { "X-Obrador-Proxy-Token": "panel-token-value" } } },
      mode,
    );
    assert.deepEqual(
      routers.panel?.middlewares,
      ["noindex", "admin-only", "panel-proxy-token"],
      mode,
    );
    const others = Object.entries(routers).filter(([name]) => name !== "panel");
    for (const [name, router] of others) {
      const usesToken = router.middlewares?.includes("panel-proxy-token") ?? false;
      assert.equal(usesToken, false, `${mode}: ${name}`);
    }
  }
});

test("the token appears once in the rendered file, in the panel middleware", () => {
  const text = renderDynamicConfig(base);

  assert.equal(text.split("panel-token-value").length - 1, 1);
  assert.match(text, /X-Obrador-Proxy-Token: panel-token-value/);
});

test("the sign-in and the images of the preview need the pass, whichever header names it", () => {
  const { routers } = buildDynamicConfig({ ...base, previewHost: "preview.example.com:8080" }).http;
  const host = "Host(`preview.example.com`)";
  const forwarded = "HeaderRegexp(`X-Forwarded-Host`, `(?i)^preview\\.example\\.com(:[0-9]+)?$`)";

  assert.deepEqual(routers["preview-auth"], {
    rule: `(${host} || ${forwarded}) && PathPrefix(\`/_auth\`)`,
    priority: 940,
    middlewares: ["noindex", "preview-pass"],
    service: "auth",
  });
  assert.deepEqual(routers["preview-media"], {
    rule: `(${host} || ${forwarded}) && PathPrefix(\`/_media\`)`,
    priority: 860,
    middlewares: ["noindex", "preview-pass"],
    service: "media",
  });
});

test("only the address that gives the pass is open on the preview host", () => {
  const { routers } = buildDynamicConfig(base).http;
  const open = Object.values(routers).filter(
    ({ rule, middlewares }) => rule.includes("preview.example.com") && middlewares === undefined,
  );

  assert.deepEqual(
    open.map(({ rule }) => rule),
    ["Host(`preview.example.com`) && Path(`/_auth/preview/enter`)"],
  );
});

test("the media router serves the app host without the admin check, in every mode", () => {
  const rule = "Host(`app.example.com`) && PathPrefix(`/_media`)";
  const modes: Array<[string, Partial<ProxyState>]> = [
    ["session", {}],
    ["pairing", { agentGate: "pairing" }],
    ["acme", { tlsMode: "acme" }],
    ["no preview", { previewHost: undefined }],
    ["no release", { activePort: null }],
  ];

  for (const [mode, change] of modes) {
    const state = { ...base, ...change };
    const { routers, services } = buildDynamicConfig(state).http;
    const media = routers.media;

    assert.equal(media?.rule, rule, mode);
    assert.equal(media?.service, "media", mode);
    assert.equal(media?.middlewares, undefined, mode);
    assert.deepEqual(
      services.media,
      { loadBalancer: { servers: [{ url: "http://127.0.0.1:4400" }] } },
      mode,
    );

    const priority = (name: string) => routers[name]?.priority ?? Number.NaN;
    assert.ok(priority("media") < priority("auth"), mode);
    assert.ok(priority("media") > priority("app"), mode);
    if (state.previewHost !== undefined) assert.ok(priority("media") > priority("preview"), mode);

    const expectedTls = state.tlsMode === "acme" ? { certResolver: "le" } : undefined;
    assert.deepEqual(media?.tls, expectedTls, mode);
    assert.deepEqual(
      media?.entryPoints,
      state.tlsMode === "acme" ? ["websecure"] : undefined,
      mode,
    );
  }
});

test("while the agent is stopped, the deployer answers on its host behind the same admin check", () => {
  const running = buildDynamicConfig(base).http.routers.agent;
  const stopped = buildDynamicConfig({ ...base, agentStopped: true }).http.routers.agent;

  assert.equal(running?.service, "t3code");
  assert.equal(stopped?.service, "deployer");
  assert.deepEqual(stopped?.middlewares, running?.middlewares);
});

test("a refresh writes the agent's new state and keeps the active port", async () => {
  const file = join(tempDir(), "dynamic.yml");
  const { activePort: _port, agentStopped: _stopped, websiteOffline, ...settings } = base;
  let stopped = false;
  const proxy = createProxy(file, settings, () => ({ agentStopped: stopped, websiteOffline }));

  await proxy.apply(5007);
  stopped = true;
  await proxy.refresh();

  const written = readFileSync(file, "utf8");
  assert.match(written, /service: deployer\n/);
  assert.match(written, /http:\/\/127\.0\.0\.1:5007/);
});

test("while the website is offline, its pages and images go to the deployer and the rest stays", () => {
  const online = buildDynamicConfig(base).http;
  const offline = buildDynamicConfig({ ...base, websiteOffline: true }).http;

  assert.equal(offline.routers.app?.rule, online.routers.app?.rule);
  assert.equal(offline.routers.app?.service, "maintenance");
  assert.deepEqual(offline.routers.app?.middlewares, ["maintenance-path"]);
  // Without its own router, a request for an image falls to the router of the pages.
  assert.equal(offline.routers.media, undefined);
  assert.equal(JSON.stringify(offline.services).includes(":5007"), false);

  const { app: _app, media: _media, ...others } = online.routers;
  const { app: _offlineApp, ...othersOffline } = offline.routers;
  assert.deepEqual(othersOffline, others);
});

test("a new release does not open a website that is offline, and going online serves it", async () => {
  const file = join(tempDir(), "dynamic.yml");
  const { activePort: _port, agentStopped, websiteOffline: _offline, ...settings } = base;
  let websiteOffline = true;
  const proxy = createProxy(file, settings, () => ({ agentStopped, websiteOffline }));

  await proxy.apply(5008);
  assert.doesNotMatch(readFileSync(file, "utf8"), /127\.0\.0\.1:5008/);

  websiteOffline = false;
  await proxy.refresh();
  assert.match(readFileSync(file, "utf8"), /127\.0\.0\.1:5008/);
});

test("a website that goes offline during a release change ends offline", async () => {
  const file = join(tempDir(), "dynamic.yml");
  const { activePort: _port, agentStopped, websiteOffline: _offline, ...settings } = base;
  let websiteOffline = false;
  const proxy = createProxy(file, settings, () => ({ agentStopped, websiteOffline }));

  for (let round = 0; round < 500; round += 1) {
    websiteOffline = false;
    const change = proxy.apply(5008);
    websiteOffline = true;
    await Promise.all([change, proxy.refresh()]);

    assert.doesNotMatch(readFileSync(file, "utf8"), /127\.0\.0\.1:5008/);
  }
});
