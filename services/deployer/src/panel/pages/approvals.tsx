import type { JSX } from "hono/jsx/jsx-runtime";
import type { Diff } from "@/git/mirror.ts";
import { shortId } from "@/short-id.ts";
import type { PendingApproval } from "@/state.ts";
import { PostForm } from "./post-form.tsx";
import { ReleaseId } from "./release-id.tsx";
import { StateBadge } from "./state-badge.tsx";
import { Time } from "./time.tsx";

function DiffLine({ line }: { line: string }): JSX.Element {
  const kind = line.startsWith("diff --git")
    ? "file"
    : line.startsWith("@@")
      ? "hunk"
      : line.startsWith("+") && !line.startsWith("+++")
        ? "add"
        : line.startsWith("-") && !line.startsWith("---")
          ? "del"
          : "";
  return <span class={kind}>{line === "" ? " " : line}</span>;
}

export type ApprovalView = {
  pending: PendingApproval;
  diff: Diff | null;
  diffError: string | null;
};

type ApprovalCardProps = { view: ApprovalView; activeId: string | null };

function comparedWith(diff: Diff): string {
  return diff.base === null ? "Nothing, so every file is shown" : shortId(diff.base);
}

function ApprovalCard({ view, activeId }: ApprovalCardProps): JSX.Element {
  const { pending, diff } = view;
  const liveCodeMissing = diff !== null && diff.base === null && activeId !== null;

  return (
    <section class="card pending-card">
      <StateBadge visual="pending" /> <ReleaseId id={pending.release} />
      <dl class="facts">
        <div>
          <dt>Requested by</dt>
          <dd>{pending.requestedBy}</dd>
        </div>
        <div>
          <dt>At</dt>
          <dd>
            <Time iso={pending.requestedAt} />
          </dd>
        </div>
        <div>
          <dt>Compared with</dt>
          <dd>{diff === null ? "Not available" : comparedWith(diff)}</dd>
        </div>
      </dl>
      <div class="actions">
        <PostForm action="/_obrador/approvals/approve" fields={{ release: pending.release }}>
          <button class="primary">Approve and deploy</button>
        </PostForm>
        <PostForm action="/_obrador/approvals/reject" fields={{ release: pending.release }}>
          <button class="danger">Reject</button>
        </PostForm>
      </div>
      <h2>Changes</h2>
      {liveCodeMissing ? (
        <p class="warning" role="alert">
          <span>
            Obrador has no copy of the code of the live version, so it cannot tell what changes. The
            list shows every file of the new version.
          </span>
        </p>
      ) : null}
      {diff?.truncated === true ? (
        <p class="warning" role="alert">
          <span>
            This diff is cut off. It does not show every change; review the commit in the workspace
            before approving.
          </span>
        </p>
      ) : null}
      {diff === null ? (
        <p class="notice error">The diff is not available: {view.diffError ?? "unknown error"}</p>
      ) : (
        <pre class="diff">
          {diff.text.split("\n").map((line) => (
            <DiffLine line={line} />
          ))}
        </pre>
      )}
    </section>
  );
}

export function approvalsPage(
  views: readonly ApprovalView[],
  activeId: string | null,
): JSX.Element {
  return (
    <>
      <h1>Approvals</h1>
      <p class="lead">
        While approval is required, a deploy waits here until an admin reads the diff. The control
        at the top of the page switches approval on and off.
      </p>
      {views.length === 0 ? (
        <p id="no-approvals" class="empty">
          Nothing is waiting for approval.
        </p>
      ) : (
        views.map((view) => <ApprovalCard view={view} activeId={activeId} />)
      )}
    </>
  );
}
