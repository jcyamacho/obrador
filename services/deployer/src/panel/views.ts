import type { JSX } from "hono/jsx/jsx-runtime";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { LogKind, PanelOperations } from "@/deployer.ts";
import { errorMessage } from "@/logging.ts";
import type { PairingResult } from "@/t3/pairing.ts";
import { type PanelContext, type PanelSettings, panelWarnings } from "./context.ts";
import type { Shell } from "./layout.tsx";
import { type ApprovalView, approvalsPage } from "./pages/approvals.tsx";
import { backupsPage } from "./pages/backups.tsx";
import { type LogView, logsPage } from "./pages/logs.tsx";
import { messagePage } from "./pages/message.tsx";
import { type OverviewData, overviewPage } from "./pages/overview.tsx";
import { testAccountsPage } from "./pages/test-accounts.tsx";
import { variablesPage } from "./pages/variables.tsx";
import { PANEL_BUILD } from "./script.ts";
import type { LiveAnswer } from "./state.ts";

const LOG_TAIL = 500;

type Frame = {
  current: Shell["current"];
  title: string;
  overview?: OverviewData;
  logs?: LogView;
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
      brand: settings.siteName ?? "Obrador",
      current: frame.current,
      deployMode: status.deployMode,
      warnings,
      pendingCount: status.pending.length,
      notice: c.var.notice,
      overview: frame.overview,
      logs: frame.logs,
    };
    c.status(frame.status ?? 200);
    return c.render(body, { shell });
  }

  async function overviewData(
    c: PanelContext,
    pairing: PairingResult | null,
  ): Promise<OverviewData> {
    return {
      status: await operations.status(),
      onboarding: await operations.onboarding(),
      modelCredentialConfigured: settings.modelCredentialConfigured,
      media: await operations.mediaUsage(),
      backupFailures: operations.backupFailures(),
      memory: settings.memoryByPart ? await operations.memory() : undefined,
      places: [...c.var.places],
      pairing,
    };
  }

  async function logView(kind: LogKind, release: string | undefined): Promise<LogView> {
    const result = await operations.logs({ kind, release, tail: LOG_TAIL });
    if (!result.ok) return { kind, release: release ?? null, lines: [], message: result.message };
    return { kind, release: result.release, lines: result.lines, message: null };
  }

  return {
    async overview(c: PanelContext, pairing: PairingResult | null): Promise<Response> {
      const overview = await overviewData(c, pairing);
      return send(c, { current: "releases", title: "Overview", overview }, overviewPage(overview));
    },

    // The answers that the panel's script asks for. Every page needs the first one, and the others
    // also hold what the overview or the logs page shows.
    async live(c: PanelContext): Promise<Response> {
      const { pending } = await operations.status();
      return c.json<LiveAnswer>({ build: PANEL_BUILD, waiting: pending.length });
    },

    async liveOverview(c: PanelContext): Promise<Response> {
      const overview = await overviewData(c, null);
      const waiting = overview.status.pending.length;
      return c.json<LiveAnswer>({ build: PANEL_BUILD, waiting, overview });
    },

    async liveLogs(c: PanelContext, kind: LogKind, release: string | undefined): Promise<Response> {
      const logs = await logView(kind, release);
      const { pending } = await operations.status();
      return c.json<LiveAnswer>({ build: PANEL_BUILD, waiting: pending.length, logs });
    },

    async logs(c: PanelContext, kind: LogKind, release: string | undefined): Promise<Response> {
      const logs = await logView(kind, release);
      return send(c, { current: "logs", title: "Logs", logs }, logsPage(logs));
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
