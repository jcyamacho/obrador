import { randomBytes } from "node:crypto";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { z } from "zod";
import type { PanelContext } from "./context.ts";
import type { Notice } from "./layout.tsx";

const COOKIE = "obrador_notice";
const PATH = "/_obrador";
const SECONDS_TO_LIVE = 60;
// Browsers drop a cookie of more than about 4 KB, and encoding can triple the size of a message.
const LONGEST_MESSAGE = 300;

const noticeSchema = z.object({ kind: z.enum(["ok", "error"]), message: z.string() });

function shortened(message: string): string {
  if (message.length <= LONGEST_MESSAGE) return message;
  return `${message.slice(0, LONGEST_MESSAGE)}…`;
}

export type Flash = ReturnType<typeof createFlash>;

// Carries the result of an action to the page that the browser is sent to next, in a cookie that
// the page reads once and removes.
export function createFlash() {
  // Other pages of the agent host, and sites under the same parent domain, can set a cookie for
  // the panel. The signature keeps them from putting a message of their own in it.
  const key = randomBytes(32);

  return {
    async keep(c: PanelContext, notice: Notice): Promise<void> {
      const value = JSON.stringify({ kind: notice.kind, message: shortened(notice.message) });
      await setSignedCookie(c, COOKIE, value, key, {
        path: PATH,
        httpOnly: true,
        // Not `Strict`: a link from the website, which can be another site, may end in a notice.
        sameSite: "Lax",
        secure: c.var.scheme === "https",
        maxAge: SECONDS_TO_LIVE,
      });
    },

    async take(c: PanelContext): Promise<Notice | undefined> {
      const value = await getSignedCookie(c, key, COOKIE);
      if (value === undefined) return undefined;

      deleteCookie(c, COOKIE, { path: PATH });
      // Not signed with this key: written by someone else, or before the deployer restarted.
      if (value === false) return undefined;
      return noticeSchema.parse(JSON.parse(value));
    },
  };
}
