import type { Context } from "hono";
import { every } from "hono/combine";
import { raw } from "hono/html";
import type { PropsWithChildren } from "hono/jsx";
import { jsxRenderer, useRequestContext } from "hono/jsx-renderer";
import { NONCE, type SecureHeadersVariables, secureHeaders } from "hono/secure-headers";
import SCRIPT from "./client.js" with { type: "text" };
import { Favicon } from "./favicon.tsx";
import type { PageName } from "./page-link.tsx";
import STYLE from "./style.css" with { type: "text" };

export type PageEnv = {
  Variables: SecureHeadersVariables & {
    /** The name above every page. */
    brand: string;
  };
};

function pageNonce(c: Context<PageEnv>): string {
  const nonce = c.get("secureHeadersNonce");
  if (nonce === undefined) {
    throw new Error(`${c.req.path} renders a page without pageMiddleware`);
  }
  return nonce;
}

export type PageProps = PropsWithChildren<{
  /** Tells the inline script which form the page holds. */
  name: PageName | "forbidden";
  title: string;
  /** Already sanitized with `sanitizeRedirect`. */
  redirect: string;
}>;

/**
 * The document around every auth page. It renders only behind
 * `pageMiddleware`, which gives it the nonce of the request.
 */
export function Page(props: PageProps) {
  const c = useRequestContext<PageEnv>();
  const nonce = pageNonce(c);
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{props.title}</title>
        <Favicon />
        <style nonce={nonce}>{raw(STYLE)}</style>
      </head>
      <body data-page={props.name} data-redirect={props.redirect}>
        <div class="frame">
          <p class="brand">{c.var.brand}</p>
          <main class="card">
            {props.children}
            <noscript>
              <p class="hint">This page needs JavaScript.</p>
            </noscript>
          </main>
        </div>
        <script nonce={nonce}>{raw(SCRIPT)}</script>
      </body>
    </html>
  );
}

/**
 * The headers of every HTML answer. A page runs only the inline style and
 * script that carry the nonce of its request. Traefik owns the transport, so
 * this server sends no transport policy of its own.
 */
const pageHeaders = secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'none'"],
    scriptSrc: [NONCE],
    styleSrc: [NONCE],
    imgSrc: ["data:"],
    connectSrc: ["'self'"],
    baseUri: ["'none'"],
    formAction: ["'none'"],
    frameAncestors: ["'none'"],
  },
  // The reset-password URL carries a token; never send it to another origin.
  referrerPolicy: "same-origin",
  xFrameOptions: "DENY",
  strictTransportSecurity: false,
});

const documents = jsxRenderer(({ children }) => <>{children}</>, {
  docType: "<!doctype html>",
});

/** For a route that answers with a page: its headers, then `c.render(<SomePage />)`. */
export const pageMiddleware = every(pageHeaders, documents);
