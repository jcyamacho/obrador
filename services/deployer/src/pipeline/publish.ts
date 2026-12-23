import { errorMessage } from "@/logging.ts";
import { note, type Run } from "./context.ts";

async function push(run: Run): Promise<void> {
  try {
    const result = await run.deps.mirror.push(run.id);
    const outcome = result.ok ? "Pushed to the git remote." : "The push to the git remote failed.";
    run.log.write(`${outcome} ${result.output.trim()}`.trim().concat("\n"));
  } catch (error) {
    run.log.write(`The push to the git remote failed: ${errorMessage(error)}\n`);
  }
}

// Pushes the released commit to GIT_REMOTE_URL. A failure is logged and never fails the deploy.
// The deploy does not wait for the remote, which can be slow or not answer: until the deploy
// ends, no rollback can start.
export async function publishToRemote(run: Run): Promise<void> {
  if (!run.deps.pushEnabled) return;

  await run.deps.mirror.importCommit(run.id);
  note(run, "prune", "Pushing to the git remote. The deploy log shows the result.");
  void push(run);
}
