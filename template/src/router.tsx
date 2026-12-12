import { createRouter } from "@tanstack/react-router";
import { RouteError } from "@/components/route-error";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    // Route data depends on the session, so a preloaded result is never reused as fresh.
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: RouteError,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
