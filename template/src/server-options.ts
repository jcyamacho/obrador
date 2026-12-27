import type { NitroServerEntry } from "nitro/types";

/**
 * Bun closes a connection on which nothing moves for 10 seconds. That would cut each request that
 * waits longer for another service, such as a payment or an AI model. This is the longest that Bun
 * allows. The preview's dev server has no such limit.
 */
const IDLE_TIMEOUT_SECONDS = 255;

// Nitro passes these options to `Bun.serve` in a production build.
export default {
  bun: { idleTimeout: IDLE_TIMEOUT_SECONDS },
} satisfies NitroServerEntry;
