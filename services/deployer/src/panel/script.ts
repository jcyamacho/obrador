import { createHash } from "node:crypto";
import { join } from "node:path";

const built = await Bun.build({
  entrypoints: [join(import.meta.dir, "browser", "main.tsx")],
  target: "browser",
  format: "iife",
  // The same components as on the server, with the part of Hono that renders in a browser.
  jsx: { runtime: "automatic", importSource: "hono/jsx/dom", development: false },
  minify: true,
});
const [bundle] = built.outputs;
if (bundle === undefined) throw new Error("The build of the panel's script has no output.");

/** The only script of the panel. Every page carries it inline. */
export const PANEL_SCRIPT = await bundle.text();

/** Its hash, which also tells a page that stayed open whether the server has a newer script. */
export const PANEL_BUILD = createHash("sha256").update(PANEL_SCRIPT).digest("base64");

/**
 * The source that lets a content security policy run that script and no other. `'self'` would also
 * allow scripts from the agent's interface, which has the same origin as the panel.
 */
export const PANEL_SCRIPT_SOURCE = `'sha256-${PANEL_BUILD}'`;
