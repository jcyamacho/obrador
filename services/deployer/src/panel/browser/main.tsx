import type { JSX } from "hono/jsx/jsx-runtime";
import { render } from "hono/jsx/dom";
import { effect, signal } from "hono/jsx/signal";
import { Logs } from "@/panel/pages/logs.tsx";
import { Overview } from "@/panel/pages/overview.tsx";
import { type PageState, pageTitle, STATE_ID } from "@/panel/state.ts";
import { WaitingAlert, WaitingCount } from "@/panel/waiting.tsx";
import { CopyValue } from "./copy-value.tsx";
import { followEnd } from "./follow-end.ts";
import { keepCurrent, type LiveState } from "./live.ts";

function readPageState(): PageState {
  const data = document.getElementById(STATE_ID)?.textContent ?? "";
  return JSON.parse(data) as PageState;
}

// Hono replaces what the server rendered in the element. This runs while the page loads, before
// anybody can use the controls that it replaces.
function mount(id: string, Component: () => JSX.Element | null): void {
  const element = document.getElementById(id);
  if (element !== null) render(<Component />, element);
}

const page = readPageState();
const state = signal<LiveState>({ ...page, arrivals: 0 });

mount("waiting-menu", () => <WaitingCount waiting={state.value.waiting} />);
mount("waiting-link", () => <WaitingCount waiting={state.value.waiting} />);
mount("waiting-alert", () => (
  <WaitingAlert waiting={state.value.waiting} arrivals={state.value.arrivals} />
));
mount("overview", () => {
  const { overview } = state.value;
  return overview === undefined ? null : <Overview {...overview} />;
});

// Before the log is mounted, so the page also opens at the end of it.
const logs = document.getElementById("logs");
if (logs !== null) followEnd(logs);
mount("logs", () => {
  const view = state.value.logs;
  return view === undefined ? null : <Logs {...view} />;
});

for (const element of document.querySelectorAll<HTMLElement>("[data-copy]")) {
  const value = element.innerText.trim();
  render(<CopyValue value={value} label={element.dataset.copy ?? ""} />, element);
}

effect(() => {
  document.title = pageTitle(page.title, page.brand, state.value.waiting);
});

// The server renders the diffs. A list that is not empty stays as it is while an admin reads it.
if (document.getElementById("no-approvals") !== null) {
  effect(() => {
    if (state.value.waiting > 0) location.reload();
  });
}

keepCurrent(state);
