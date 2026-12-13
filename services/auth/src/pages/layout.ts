import { readFileSync } from "node:fs";

const STYLE = readFileSync(new URL("./style.css", import.meta.url), "utf8");
const SCRIPT = readFileSync(new URL("./client.js", import.meta.url), "utf8");

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapes a value for HTML text and for a quoted attribute. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

export type PageName =
  "login" | "signup" | "forgot-password" | "reset-password" | "change-password" | "forbidden";

/** Link to another auth page that keeps the redirect target. */
export function pageHref(page: PageName, redirect: string): string {
  return escapeHtml(`/_auth/${page}?redirect=${encodeURIComponent(redirect)}`);
}

export const STATUS_BOX = `<div id="status" class="status" hidden>
      <span class="status-icon" aria-hidden="true"></span>
      <span class="status-text"></span>
    </div>`;

export type DocumentOptions = {
  page: PageName;
  title: string;
  /** Already sanitized with `sanitizeRedirect`. */
  redirect: string;
  nonce: string;
  /** Trusted markup: every interpolated value in it must already be escaped. */
  content: string;
};

export function renderDocument(options: DocumentOptions): string {
  const nonce = escapeHtml(options.nonce);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${escapeHtml(options.title)}</title>
  <style nonce="${nonce}">${STYLE}</style>
</head>
<body data-page="${escapeHtml(options.page)}" data-redirect="${escapeHtml(options.redirect)}">
  <div class="frame">
    <p class="brand">Obrador</p>
    <main class="card">
      ${options.content}
      <noscript><p class="hint">This page needs JavaScript.</p></noscript>
    </main>
  </div>
  <script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>
`;
}

/** Wraps a page in a response whose CSP only runs the inline code that carries `nonce`. */
export function htmlResponse(html: string, nonce: string, status = 200): Response {
  const csp = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": csp,
      "cache-control": "no-store",
      // The reset-password URL carries a token; never send it to another origin.
      "referrer-policy": "same-origin",
      "x-content-type-options": "nosniff",
    },
  });
}
