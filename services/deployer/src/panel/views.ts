import type { JSX } from "hono/jsx/jsx-runtime";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { LogKind, PanelOperations } from "@/deployer.ts";
import { errorMessage } from "@/logging.ts";
import type { PairingResult } from "@/t3/pairing.ts";
import { type PanelContext, type PanelSettings, panelWarnings } from "./context.ts";
import type { Shell } from "./layout.tsx";
import { type ApprovalView, approvalsPage } from "./pages/approvals.tsx";
import { backupsPage } from "./pages/backups.tsx";
import { logsPage } from "./pages/logs.tsx";
import { memoryDocument } from "./pages/memory.tsx";
import { messagePage } from "./pages/message.tsx";
import { onboardingBlock } from "./pages/onboarding.tsx";
import { releasesPage } from "./pages/overview.tsx";
import { testAccountsPage } from "./pages/test-accounts.tsx";
import { variablesPage } from "./pages/variables.tsx";

const LOG_TAIL = 500;

type Frame = {
  current: Shell["current"];
  title: string;
  refreshSeconds?: number | undefined;
  status?: ContentfulStatusCode;
};

export type Views = ReturnType<typeof createViews>;

// Each view reads what its page shows from the deployer and answers with the whole document.
export function createViews(operations: PanelOperations, settings: PanelSettings) {
  const warnings = panelWarnings(settings);

  async function send(c: PanelContext, frame: Frame, body: JSX.Element): Promise<Response> {
    const status = await operations.status();
    const shell: Shell = {
      title: frame.title,
      current: frame.current,
      deployMode: status.deployMode,
      warnings,
      pendingCount: status.pending.length,
      notice: c.var.notice,
      refreshSeconds: frame.refreshSeconds,
    };
    c.status(frame.status ?? 200);
    return c.render(body, { shell });
  }

  return {
    async overview(c: PanelContext, pairing: PairingResult | null): Promise<Response> {
      const status = await operations.status();
      const onboarding = await operations.onboarding();
      const { places } = c.var;
      const start = onboardingBlock(onboarding, {
        places,
        deployMode: status.deployMode,
        modelCredentialConfigured: settings.modelCredentialConfigured,
      });
      const media = await operations.mediaUsage();
      const { memoryByPart } = settings;
      const body = releasesPage(status, {
        start,
        media,
        backupFailures: operations.backupFailures(),
        memoryByPart,
        places,
        pairing,
      });
      // A pairing link is shown only once, so a page that shows one does not reload itself.
      const reloads = status.running !== null && pairing === null;
      const refreshSeconds = reloads ? 5 : undefined;
      return send(c, { current: "releases", title: "Overview", refreshSeconds }, body);
    },

    async memory(c: PanelContext): Promise<Response> {
      const status = await operations.status();
      const memory = await operations.memory();
      const document = memoryDocument({ memory, agentRunning: status.agent === "running" });
      return c.render(document);
    },
    async logs(c: PanelContext, kind: LogKind, release: string | undefined): Promise<Response> {
      const result = await operations.logs({ kind, release, tail: LOG_TAIL });
      const status = await operations.status();
      const view = result.ok
        ? { kind, release: result.release, lines: result.lines, message: null }
        : { kind, release: release ?? null, lines: [], message: result.message };
      const refreshSeconds = status.running === null ? undefined : 3;
      return send(c, { current: "logs", title: "Logs", refreshSeconds }, logsPage(view));
    },

    async approvals(c: PanelContext): Promise<Response> {
      const status = await operations.status();
      const views: ApprovalView[] = [];
      for (const pending of status.pending) {
        try {
          const diff = await operations.approvalDiff(pending.release);
          views.push({ pending, diff, diffError: null });
        } catch (error) {
          views.push({ pending, diff: null, diffError: errorMessage(error) });
        }
      }
      const body = approvalsPage(views, status.active?.id ?? null);
      return send(c, { current: "approvals", title: "Approvals" }, body);
    },

    async variables(c: PanelContext): Promise<Response> {
      const listing = await operations.env();
      const user = await operations.userVariables();
      const status = await operations.status();
      const body = variablesPage(listing, user, status.active !== null);
      return send(c, { current: "variables", title: "Variables" }, body);
    },

    async backups(c: PanelContext): Promise<Response> {
      const list = await operations.backups();
      const failures = operations.backupFailures();
      return send(c, { current: "backups", title: "Backups" }, backupsPage(list, failures));
    },

    async testAccounts(c: PanelContext): Promise<Response> {
      const result = await operations.testAccounts();
      return send(c, { current: "releases", title: "Test accounts" }, testAccountsPage(result));
    },

    // A page with only a message, for a request that the panel does not serve.
    message(
      c: PanelContext,
      status: ContentfulStatusCode,
      title: string,
      text: string,
    ): Promise<Response> {
      return send(c, { current: "releases", title, status }, messagePage(title, text));
    },
  };
}
