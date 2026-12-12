import { errorMessage } from "../logging.ts";
import { note, type Run } from "./context.ts";

// Pushes the released commit to GIT_REMOTE_URL. A failure is logged and never fails the deploy.
export async function publishToRemote(run: Run): Promise<void> {
  if (!run.deps.pushEnabled) return;

  try {
    await run.deps.mirror.importCommit(run.id);
    const result = await run.deps.mirror.push(run.id);
    const outcome = result.ok ? "Pushed to the git remote." : "The push to the git remote failed.";
    note(run, "prune", `${outcome} ${result.output.trim()}`.trim());
  } catch (error) {
    note(run, "prune", `The push to the git remote failed: ${errorMessage(error)}`);
  }
}
