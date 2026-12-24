import type { Signal } from "hono/jsx/signal";
import type { LiveAnswer } from "@/panel/state.ts";

export type LiveState = LiveAnswer & {
  // How many times the number of waiting approvals grew while the page was open.
  arrivals: number;
};

const ADDRESS = "/_obrador/live";
const VISIBLE_SECONDS = 5;
// A hidden tab still counts the approvals, because its title shows them.
const HIDDEN_SECONDS = 30;
const TIMEOUT_MS = 10_000;

/**
 * The state of a page after an answer of the server. While the controls are in use, only the
 * memory figures of the overview change, because they never move a control.
 */
export function nextState(
  before: LiveState,
  answer: LiveAnswer,
  controlsInUse: boolean,
): LiveState {
  const arrivals = answer.waiting > before.waiting ? before.arrivals + 1 : before.arrivals;
  const next = { ...before, waiting: answer.waiting, arrivals };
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

async function ask(state: LiveState): Promise<LiveAnswer | null> {
  const wantsOverview = state.overview !== undefined && !document.hidden;
  const response = await fetch(wantsOverview ? `${ADDRESS}/overview` : ADDRESS, {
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
    const seconds = document.hidden ? HIDDEN_SECONDS : VISIBLE_SECONDS;
    timer = setTimeout(update, seconds * 1000);
  }

  document.addEventListener("visibilitychange", update);
  schedule();
}
