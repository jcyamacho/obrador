import { z } from "zod";
import { errorMessage, moduleLogger } from "@/logging.ts";
import { T3CODE_PORT } from "./pairing.ts";

const log = moduleLogger("t3");
const SESSION_URL = `http://127.0.0.1:${T3CODE_PORT}/api/auth/session`;
const TIMEOUT_MS = 3000;

// "unreachable" means that T3 Code does not answer, for example while it starts.
export type BrowserLink = "linked" | "not-linked" | "unreachable";

type Send = (url: string, init: RequestInit) => Promise<Response>;

const sessionState = z.object({ authenticated: z.boolean() });

// Asks T3 Code whether the browser that sent these cookies is paired with it. T3 Code keeps its
// session in a cookie of the agent host, which the panel shares, so the panel receives it too.
export async function readBrowserLink(
  cookies: string | undefined,
  send: Send = fetch,
): Promise<BrowserLink> {
  const headers: Record<string, string> = cookies === undefined ? {} : { cookie: cookies };

  try {
    const response = await send(SESSION_URL, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) {
      log.warn("T3 Code answered {status} to the session lookup", { status: response.status });
      return "unreachable";
    }

    const body: unknown = await response.json();
    const session = sessionState.parse(body);
    return session.authenticated ? "linked" : "not-linked";
  } catch (error) {
    log.warn("The session lookup in T3 Code failed: {message}", { message: errorMessage(error) });
    return "unreachable";
  }
}
