import type { Signal } from "hono/jsx/signal";
import type { LiveAnswer } from "@/panel/state.ts";

export type LiveState = LiveAnswer & {
  // How many times the number of waiting approvals grew while the page was open.
  arrivals: number;
};

const ADDRESS = "/_obrador/live";
const VISIBLE_SECONDS = 5;
// An admin follows a log line by line.
const LOGS_SECONDS = 2;
// A hidden tab still counts the approvals, because its title shows them.
const HIDDEN_SECONDS = 30;
const TIMEOUT_MS = 10_000;

/**
 * The state of a page after an answer of the server. While the controls are in use, only the
 * memory figures of the overview change, because they never move a control. A log always changes,
 * because its controls are above it.
 */
export function nextState(
  before: LiveState,
  answer: LiveAnswer,
  controlsInUse: boolean,
): LiveState {
  const arrivals = answer.waiting > before.waiting ? before.arrivals + 1 : before.arrivals;
  const logs = answer.logs ?? before.logs;
  const next = { ...before, waiting: answer.waiting, arrivals, logs };
  if (before.overview === undefined || answer.overview === undefined) return next;

  const { memory } = answer.overview;
  // A pairing link is shown only once, so no later answer holds it.
  const { pairing } = before.overview;
  const overview = controlsInUse ? { ...before.overview, memory } : { ...answer.overview, pairing };
  return { ...next, overview };
}

// While an admin points at a control or has a confirmation open, a control that moves could
// receive a click meant for another one.
function areControlsInUse(): boolean {
  const pointedAt = "main :is(a, button, summary, input):is(:hover, :focus-visible)";
  return document.querySelector(`${pointedAt}, main details[open]`) !== null;
}

// A reload would lose the text of a form.
function reloadUnlessTyping(): void {
  if (document.querySelector('main :is(input[type="text"], textarea)') === null) location.reload();
}

function addressFor(state: LiveState): string {
  if (document.hidden) return ADDRESS;
  if (state.overview !== undefined) return `${ADDRESS}/overview`;
  // The address of the page names the log that it shows.
  if (state.logs !== undefined) return `${ADDRESS}/logs${location.search}`;
  return ADDRESS;
}

function secondsUntilNext(state: LiveState): number {
  if (document.hidden) return HIDDEN_SECONDS;
  return state.logs === undefined ? VISIBLE_SECONDS : LOGS_SECONDS;
}

async function ask(state: LiveState): Promise<LiveAnswer | null> {
  const response = await fetch(addressFor(state), {
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // The session ended, and a reload leads to the sign-in page.
  if (response.type === "opaqueredirect") {
    reloadUnlessTyping();
    return null;
  }
  if (!response.ok) return null;

  const answer = (await response.json()) as LiveAnswer;
  // The server was updated, and this script may not understand its answers.
  if (answer.build !== state.build) {
    reloadUnlessTyping();
    return null;
  }
  return answer;
}

/** Asks the panel for its current state again and again, and writes it to the signal. */
export function keepCurrent(state: Signal<LiveState>): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;

  async function update(): Promise<void> {
    clearTimeout(timer);
    latest += 1;
    const round = latest;

    // A request that fails changes nothing: the next one brings the current state.
    const answer = await ask(state.value).catch(() => null);
    if (round !== latest) return;

    if (answer !== null) state.value = nextState(state.value, answer, areControlsInUse());
    schedule();
  }

  function schedule(): void {
    timer = setTimeout(update, secondsUntilNext(state.value) * 1000);
  }

  document.addEventListener("visibilitychange", update);
  schedule();
}
