import type { Plugin, ProxyOptions } from "vite";

// The dev server's proxy to the appliance's stable services. Behind the appliance's own proxy
// the browser never needs it: /_auth and /_media are routed to the services before a request
// reaches the dev server. It serves someone who opens the dev server directly, at
// http://localhost:5173, so that sign-in and uploads work there too.
//
// Every proxied request is presented to the services as a request for the preview host. That
// pins it to the preview's side: the media service picks its store by host, so nothing sent
// through here can read or write the live site's images.

const services = { "/_auth": "http://127.0.0.1:4100", "/_media": "http://127.0.0.1:4400" };

/** Where each service prefix is forwarded to. */
export type ServiceTargets = Record<keyof typeof services, string>;

/**
 * The `Origin` to send on. The services accept a write only from their own origin, which for
 * them is the preview host. A request the browser made from the dev server's own pages gets
 * that origin. Any other origin is passed on unchanged, so the services still refuse a write
 * that a foreign page triggered.
 */
export function forwardedOrigin(
  origin: string | undefined,
  devServerHost: string | undefined,
  previewHost: string,
): string | undefined {
  return origin !== undefined && origin === `http://${devServerHost}`
    ? `http://${previewHost}`
    : origin;
}

/** The `server.proxy` entries for the stable services, or none without a preview host. */
export function stableServiceProxy(
  previewHost: string | undefined,
  targets: ServiceTargets = services,
): Record<string, ProxyOptions> {
  if (!previewHost) {
    return {};
  }

  const entries = Object.entries(targets).map(([prefix, target]): [string, ProxyOptions] => [
    prefix,
    {
      target,
      // Set on every request, replacing whatever the client sent.
      headers: { "x-forwarded-host": previewHost, "x-forwarded-proto": "http" },
      // The auth server may issue its cookie for a parent domain. The browser is on localhost
      // here and would drop it, so the cookie is issued for the host the browser is on.
      cookieDomainRewrite: "",
      configure: (proxy) => {
        proxy.on("proxyReq", (proxyRequest, request) => {
          const origin = forwardedOrigin(request.headers.origin, request.headers.host, previewHost);

          if (origin !== undefined) {
            proxyRequest.setHeader("origin", origin);
          }
        });
      },
    },
  ]);

  return Object.fromEntries(entries);
}

/**
 * The Vite plugin that installs the proxy. Nitro's dev middleware runs before Vite's own
 * middlewares, the proxy among them, and answers every path it does not recognize with the app.
 * It leaves alone a path on which another middleware is mounted, so a pass-through middleware
 * on each prefix lets those requests reach the proxy.
 */
export function stableServices(
  previewHost: string | undefined,
  targets: ServiceTargets = services,
): Plugin {
  const proxy = stableServiceProxy(previewHost, targets);

  return {
    name: "obrador:stable-services",
    apply: "serve",
    config: () => ({ server: { proxy } }),
    configureServer(server) {
      for (const prefix of Object.keys(proxy)) {
        server.middlewares.use(prefix, (_request, _response, next) => next());
      }
    },
  };
}
