import { adminClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// The auth server is a separate service that the proxy mounts under /_auth on this origin.
// The app only calls it: Better Auth is never configured on the app's own server.
export const authClient = createAuthClient({
  basePath: "/_auth/api",
  plugins: [adminClient()],
});
