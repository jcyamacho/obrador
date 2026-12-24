import type { JSX } from "hono/jsx/jsx-runtime";
import type { LogKind } from "@/deployer.ts";
import { ReleaseId } from "./release-id.tsx";

// It travels to the browser as JSON, so it holds only plain data.
export type LogView = {
  kind: LogKind;
  release: string | null;
  lines: string[];
  message: string | null;
};

const LOG_TABS: Array<[LogKind, string]> = [
  ["deploy", "Deploy"],
  ["release", "Release"],
  ["preview", "Preview"],
];

export function Logs(view: LogView): JSX.Element {
  const tabLinks = LOG_TABS.map(([kind, label]) => {
    const query = view.release === null || kind === "preview" ? "" : `&release=${view.release}`;
    return (
      <a
        href={`/_obrador/logs?kind=${kind}${query}`}
        aria-current={kind === view.kind ? "true" : "false"}
      >
        {label}
      </a>
    );
  });
  const subject =
    view.release === null ? null : (
      <>
        {" "}
        of <ReleaseId id={view.release} />
      </>
    );

  return (
    <>
      <h1>Logs</h1>
      <div class="tabs">{tabLinks}</div>
      <p class="lead">
        {view.kind} log{subject}, newest lines last.
      </p>
      {view.message !== null ? (
        <p class="empty">{view.message}</p>
      ) : view.lines.length === 0 ? (
        <p class="empty">This log is empty.</p>
      ) : (
        <pre>{view.lines.join("\n")}</pre>
      )}
    </>
  );
}

export function logsPage(view: LogView): JSX.Element {
  return (
    <div id="logs">
      <Logs {...view} />
    </div>
  );
}
