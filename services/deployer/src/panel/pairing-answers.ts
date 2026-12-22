import { randomBytes } from "node:crypto";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { PanelContext } from "./context.ts";
import type { PairingAnswer } from "./pages/pairing.tsx";

const COOKIE = "obrador_pairing";
const PATH = "/_obrador";
const SECONDS_TO_LIVE = 60;

// Carries the answer to a pairing request to the page that the browser is sent to next, which
// reads it once. The answer can hold a link that gives access to the agent, so it stays in this
// process, and the browser gets only a random id for it.
export function createPairingAnswers() {
  const waiting = new Map<string, PairingAnswer>();

  return {
    keep(c: PanelContext, answer: PairingAnswer): void {
      const id = randomBytes(32).toString("base64url");
      waiting.set(id, answer);
      setTimeout(() => waiting.delete(id), SECONDS_TO_LIVE * 1000).unref();

      setCookie(c, COOKIE, id, {
        path: PATH,
        httpOnly: true,
        sameSite: "Strict",
        secure: c.var.scheme === "https",
        maxAge: SECONDS_TO_LIVE,
      });
    },

    take(c: PanelContext): PairingAnswer | null {
      const id = getCookie(c, COOKIE);
      if (id === undefined) return null;

      deleteCookie(c, COOKIE, { path: PATH });
      const answer = waiting.get(id) ?? null;
      waiting.delete(id);
      return answer;
    },
  };
}
