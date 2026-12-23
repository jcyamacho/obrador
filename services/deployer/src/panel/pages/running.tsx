import type { JSX } from "hono/jsx/jsx-runtime";
import type { LockHolder } from "@/state.ts";
import { CancelIcon } from "./icons.tsx";
import { PostForm } from "./post-form.tsx";

// Only a deploy and a rollback can be cancelled: a restore must not stop halfway.
function isCancellable(holder: LockHolder): boolean {
  return holder.operation === "deploy" || holder.operation === "rollback";
}

export function RunningOperation({ holder }: { holder: LockHolder }): JSX.Element {
  return (
    <div class="notice running" role="status">
      <span>
        A {holder.operation} started by {holder.by} is running.{" "}
        <a href="/_obrador/logs?kind=deploy">Follow the log</a>.
      </span>
      {isCancellable(holder) ? (
        <PostForm action="/_obrador/cancel">
          <button>
            <CancelIcon />
            Cancel the {holder.operation}
          </button>
        </PostForm>
      ) : null}
    </div>
  );
}
