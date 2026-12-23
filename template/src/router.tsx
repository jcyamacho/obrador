import { createRouter } from "@tanstack/react-router";
import { RouteError } from "@/components/route-error";
import { pageTransitionTypes } from "@/lib/page-transition";
import { site } from "@/lib/site";
import { routeTree } from "./routeTree.gen";

// Whether the browser animated the last step through the history itself. The next navigation
// reads it and sets it back.
let animatedByBrowser = false;

if (typeof window !== "undefined") {
  window.addEventListener(
    "popstate",
    (event) => {
      animatedByBrowser = event.hasUAVisualTransition;
    },
    { capture: true },
  );
}

function hashScrollBehavior(): ScrollBehavior {
  const wantsMotion =
    site.motion &&
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: no-preference)").matches;

  return wantsMotion ? "smooth" : "instant";
}

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    // Route data depends on the session, so a preloaded result is never reused as fresh.
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: RouteError,
    // The animation itself is in src/styles/motion.css.
    defaultViewTransition: {
      types: (change) => {
        const types = site.motion && pageTransitionTypes(change, animatedByBrowser);
        animatedByBrowser = false;
        return types;
      },
    },
    defaultHashScrollIntoView: { behavior: hashScrollBehavior() },
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
