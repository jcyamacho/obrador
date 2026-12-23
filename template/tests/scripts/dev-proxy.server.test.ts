import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type PluginOption, type ViteDevServer } from "vite";
import viteConfig from "../../vite.config.ts";
import { stableServices } from "../../scripts/dev-proxy.ts";

// Starts a real dev server on a free port, beside the preview. Stand-ins on free ports take the
// place of the services.
setDefaultTimeout(60_000);

const previewHost = "preview.example.com";
const workDirectory = mkdtempSync(join(tmpdir(), "obrador-app-dev-"));

const settings = { signupEnabled: false, recoveryEnabled: false };

type Received = { path: string; forwardedHost: string | null; origin: string | null };

function standIn(received: Received[]) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      received.push({
        path: new URL(request.url).pathname,
        forwardedHost: request.headers.get("x-forwarded-host"),
        origin: request.headers.get("origin"),
      });

      if (request.method === "GET" && request.url.endsWith("/_auth/settings")) {
        return Response.json(settings);
      }
      if (request.url.endsWith("/_auth/api/get-session")) {
        return Response.json(null);
      }

      return Response.json(
        { from: "stand-in" },
        { headers: { "set-cookie": `session=1; Domain=${previewHost}; Path=/` } },
      );
    },
  });
}

const authReceived: Received[] = [];
const mediaReceived: Received[] = [];
const auth = standIn(authReceived);
const media = standIn(mediaReceived);

let devServer: ViteDevServer;
let devServerUrl: string;

function isStableServices(plugin: PluginOption): boolean {
  return (
    typeof plugin === "object" &&
    plugin !== null &&
    "name" in plugin &&
    plugin.name === "obrador:stable-services"
  );
}

beforeAll(async () => {
  // The app's server code reads these when Nitro starts it.
  process.env.NODE_ENV ??= "development";
  process.env.DATABASE_URL ??= `file:${join(workDirectory, "app.db")}`;
  process.env.AUTH_INTERNAL_URL = auth.url.origin;
  process.env.APP_HOST ??= "app.example.com";
  process.env.AGENT_HOST ??= "agent.example.com";

  const config = viteConfig({ command: "serve", mode: "development" });
  const plugins = config.plugins ?? [];

  expect(plugins.filter(isStableServices)).toHaveLength(1);

  const targets = { "/_auth": auth.url.origin, "/_media": media.url.origin };
  const withStandIns = plugins.map((plugin) =>
    isStableServices(plugin) ? stableServices(previewHost, targets) : plugin,
  );

  devServer = await createServer({
    ...config,
    configFile: false,
    root: join(import.meta.dir, "../.."),
    cacheDir: join(workDirectory, "vite"),
    logLevel: "silent",
    plugins: withStandIns,
    server: { ...config.server, port: 0, strictPort: false },
  });
  await devServer.listen();

  const { port } = devServer.httpServer?.address() as AddressInfo;
  devServerUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await devServer?.close();
  await auth.stop(true);
  await media.stop(true);
  rmSync(workDirectory, { recursive: true, force: true });
});

test("the dev server forwards /_media to the media service as a request for the preview", async () => {
  const response = await fetch(`${devServerUrl}/_media/api/limits`);

  expect(await response.json()).toEqual({ from: "stand-in" });
  expect(mediaReceived.at(-1)).toEqual({
    path: "/_media/api/limits",
    forwardedHost: previewHost,
    origin: null,
  });
});

test("the dev server forwards a write from its own page to /_auth with the preview's origin", async () => {
  const response = await fetch(`${devServerUrl}/_auth/api/sign-in/email`, {
    method: "POST",
    headers: { origin: devServerUrl },
  });

  expect(await response.json()).toEqual({ from: "stand-in" });
  expect(response.headers.get("set-cookie")).toBe("session=1; Path=/");
  expect(authReceived.at(-1)).toEqual({
    path: "/_auth/api/sign-in/email",
    forwardedHost: previewHost,
    origin: `http://${previewHost}`,
  });
});

test("the sign-up page asks for the registration setting of the host it is on", async () => {
  const response = await fetch(`${devServerUrl}/signup`, {
    headers: { "x-forwarded-host": previewHost, "x-forwarded-proto": "https" },
  });
  await response.text();

  const lookup = authReceived.find(({ path }) => path === "/_auth/settings");
  expect(response.status).toBe(200);
  expect(lookup?.forwardedHost).toBe(previewHost);
});
