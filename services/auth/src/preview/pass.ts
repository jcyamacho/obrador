import type { Context } from "hono";
import { getSignedCookie, setSignedCookie } from "hono/cookie";
import type { Proto } from "@/origin/hosts.ts";

const COOKIE = "obrador_preview_pass";

export type PreviewPass = {
  /** Gives the browser a pass that is valid for as long as the admin's session. */
  give(c: Context, proto: Proto, sessionId: string): Promise<void>;
  /** The id of the admin's session behind the pass, or null without a genuine pass. */
  read(c: Context, proto: Proto): Promise<string | null>;
};

// `__Host-` stops a page on another host of the same domain from replacing the pass. A browser
// accepts the prefix only over HTTPS.
function cookiePrefix(proto: Proto): "host" | undefined {
  return proto === "https" ? "host" : undefined;
}

/**
 * The cookie that opens the preview host. It is separate from the website's session there, so
 * the website can be used signed out or as any user. It names the admin's session, so it stops
 * working when that session ends.
 */
export function createPreviewPass(secret: string): PreviewPass {
  // Better Auth signs its cookies with the secret itself. A key of its own keeps a value signed
  // for one of the two from being accepted as the other.
  const key = new Bun.CryptoHasher("sha256", secret).update("preview-pass").digest("hex");

  return {
    async give(c, proto, sessionId) {
      const prefix = cookiePrefix(proto);
      await setSignedCookie(c, COOKIE, sessionId, key, {
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
        secure: proto === "https",
        ...(prefix === undefined ? {} : { prefix }),
      });
    },
    async read(c, proto) {
      const value = await getSignedCookie(c, key, COOKIE, cookiePrefix(proto));
      return value || null;
    },
  };
}
