import { describe, expect, it } from "bun:test";
import { decideVersionAction, type VersionSituation } from "@/lib/build-version.ts";

const behind: VersionSituation = {
  trigger: "visible",
  clientId: "build-old",
  serverId: "build-new",
  hasUnsavedInput: false,
  reloadedFor: null,
};

describe("decideVersionAction", () => {
  it.each(["visible", "navigation", "chunk-error", "server-fn-error"] as const)(
    "does nothing on %s when the tab runs the server's build",
    (trigger) => {
      expect(decideVersionAction({ ...behind, trigger, serverId: "build-old" })).toBe("none");
    },
  );

  it("does nothing when the tab has no build id, as in development", () => {
    expect(decideVersionAction({ ...behind, trigger: "navigation", clientId: "" })).toBe("none");
  });

  it("does nothing when the server could not be asked", () => {
    expect(decideVersionAction({ ...behind, trigger: "chunk-error", serverId: null })).toBe("none");
  });

  it("waits for the next navigation when the tab comes back and is behind", () => {
    expect(decideVersionAction(behind)).toBe("reload-on-navigation");
  });

  it("loads the next page as a document when the tab is behind", () => {
    expect(decideVersionAction({ ...behind, trigger: "navigation" })).toBe("reload");
  });

  it("reloads when a page file cannot be loaded and the tab is behind", () => {
    expect(decideVersionAction({ ...behind, trigger: "chunk-error" })).toBe("reload");
  });

  it("reloads after a failed server function call when no form has unsaved input", () => {
    expect(decideVersionAction({ ...behind, trigger: "server-fn-error" })).toBe("reload");
  });

  it.each(["chunk-error", "server-fn-error"] as const)(
    "only notifies on %s when a form has unsaved input",
    (trigger) => {
      const situation = { ...behind, trigger, hasUnsavedInput: true };

      expect(decideVersionAction(situation)).toBe("notify");
    },
  );

  it("loads the next page when the user leaves a form with unsaved input", () => {
    const situation = { ...behind, trigger: "navigation" as const, hasUnsavedInput: true };

    expect(decideVersionAction(situation)).toBe("reload");
  });

  it.each(["visible", "navigation", "chunk-error", "server-fn-error"] as const)(
    "never reloads twice for the same server build (%s)",
    (trigger) => {
      const situation = { ...behind, trigger, reloadedFor: "build-new" };

      expect(decideVersionAction(situation)).toBe("notify");
    },
  );

  it("reloads again for a newer server build than the one it reloaded for", () => {
    const situation = { ...behind, trigger: "navigation" as const, reloadedFor: "build-mid" };

    expect(decideVersionAction(situation)).toBe("reload");
  });
});
