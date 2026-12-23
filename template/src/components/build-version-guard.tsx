import { useRouter } from "@tanstack/react-router";
import type { CustomFetch } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { texts } from "@/i18n/texts";
import { buildId, decideVersionAction, type VersionTrigger } from "@/lib/build-version";

// The browser side of src/lib/build-version.ts: it asks the server for its build, feeds the
// decision and carries it out. Without a build id (development) nothing here runs.

const reloadedForKey = "obrador:reloaded-for-build";

// The newer build that this tab has not loaded yet. The next navigation loads its page as a document.
let newerBuildSeen: string | null = null;

let noticeVisible = false;
const noticeListeners = new Set<() => void>();

function showNotice() {
  noticeVisible = true;
  for (const listener of noticeListeners) {
    listener();
  }
}

function subscribeToNotice(listener: () => void) {
  noticeListeners.add(listener);
  return () => noticeListeners.delete(listener);
}

// Storage can be unavailable (private mode, blocked cookies). Then every build counts as not
// reloaded for, and the notice is what stops a loop.
function readReloadedFor(): string | null {
  try {
    return window.sessionStorage.getItem(reloadedForKey);
  } catch {
    return null;
  }
}

function rememberReloadFor(serverId: string): boolean {
  try {
    window.sessionStorage.setItem(reloadedForKey, serverId);
    return true;
  } catch {
    return false;
  }
}

async function fetchServerBuildId(): Promise<string | null> {
  try {
    const response = await fetch("/build-id", { cache: "no-store" });
    const body: unknown = response.ok ? await response.json() : null;
    const id = body && typeof body === "object" && "id" in body ? body.id : null;

    return typeof id === "string" && id !== "" ? id : null;
  } catch {
    return null;
  }
}

function hasUnsavedInput(): boolean {
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "form input:not([type=hidden]), form textarea",
  );

  return Array.from(fields).some((field) =>
    field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio")
      ? field.checked !== field.defaultChecked
      : field.value !== field.defaultValue,
  );
}

// Loads `href` as a document, once per server build. Without a place to record the reload it
// shows the notice instead, so a tab can never reload in a loop.
function reloadOnce(serverId: string, href: string) {
  if (rememberReloadFor(serverId)) {
    window.location.assign(href);
  } else {
    showNotice();
  }
}

function react(trigger: VersionTrigger, serverId: string | null, href = window.location.href) {
  const action = decideVersionAction({
    trigger,
    clientId: buildId,
    serverId,
    hasUnsavedInput: hasUnsavedInput(),
    reloadedFor: readReloadedFor(),
  });

  if (action === "reload-on-navigation") {
    newerBuildSeen = serverId;
  } else if (action === "reload" && serverId) {
    reloadOnce(serverId, href);
  } else if (action === "notify") {
    newerBuildSeen = serverId;
    showNotice();
  }
}

async function check(trigger: VersionTrigger) {
  if (!buildId) {
    return;
  }

  const serverId = await fetchServerBuildId();
  react(trigger, serverId);
}

/**
 * The `fetch` that server function calls use in the browser. A failed call is the moment an
 * outdated tab notices a deploy, so it asks whether the server runs a newer build.
 */
export const serverFnFetch: CustomFetch = async (input, init) => {
  try {
    const response = await fetch(input, init);

    if (!response.ok) {
      void check("server-fn-error");
    }

    return response;
  } catch (error) {
    void check("server-fn-error");
    throw error;
  }
};

/** Mounted once in the root route. Renders the "new version" notice when it is needed. */
export function BuildVersionGuard() {
  const router = useRouter();
  const visible = useSyncExternalStore(
    subscribeToNotice,
    () => noticeVisible,
    () => false,
  );

  useEffect(() => {
    if (!buildId) {
      return;
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void check("visible");
      }
    };
    // Vite dispatches this when it cannot load the file of a lazily loaded page.
    const onPreloadError = () => void check("chunk-error");
    const stopListening = router.subscribe("onBeforeNavigate", (event) => {
      if (newerBuildSeen && event.pathChanged) {
        react("navigation", newerBuildSeen, event.toLocation.href);
      }
    });

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("vite:preloadError", onPreloadError);

    return () => {
      stopListening();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("vite:preloadError", onPreloadError);
    };
  }, [router]);

  if (!visible) {
    return null;
  }

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-4 z-50 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-3 rounded-full border border-warning bg-popover py-2 pr-2 pl-4 text-sm text-popover-foreground shadow-lg"
    >
      <RefreshCw className="size-4 shrink-0 text-warning" />
      <span>{texts().newVersion.notice}</span>
      <Button size="sm" onClick={() => window.location.reload()}>
        {texts().newVersion.reload}
      </Button>
    </div>
  );
}
