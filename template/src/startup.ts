import { definePlugin } from "nitro";
// Imported for its validation: a missing variable stops the server at startup, not on a request.
import "./env.ts";

// Runs once when the server process starts, before it listens.
export default definePlugin(() => {
  // The server is only reached through the reverse proxy on the same machine, so it listens on
  // the loopback address unless HOST or NITRO_HOST says otherwise.
  process.env.HOST ??= "127.0.0.1";
});
