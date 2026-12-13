import { createCsrfMiddleware, createStart } from "@tanstack/react-start";
import { serverFnFetch } from "@/components/build-version-guard";

// With this file present, Start applies only the middleware listed here, so the check that
// rejects cross-site calls to server functions has to be named.
const csrfMiddleware = createCsrfMiddleware({
  filter: (context) => context.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware],
  serverFns: { fetch: serverFnFetch },
}));
