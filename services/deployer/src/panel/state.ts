import type { LogView } from "./pages/logs.tsx";
import type { OverviewData } from "./pages/overview.tsx";

// What the server tells the browser each time that it asks for the current state.
export type LiveAnswer = {
  // Names the script that this server sends with its pages.
  build: string;
  // How many deploys wait for approval.
  waiting: number;
  // Only for the overview page.
  overview?: OverviewData | undefined;
  // Only for the logs page.
  logs?: LogView | undefined;
};

// What a page carries for its script: the same state that the server rendered it with.
export type PageState = LiveAnswer & { title: string; brand: string };

export function pageTitle(title: string, brand: string, waiting: number): string {
  const count = waiting === 0 ? "" : `(${waiting}) `;
  return `${count}${title} · ${brand}`;
}

export const STATE_ID = "panel-state";

/** JSON that cannot close the script element that holds it. */
export function toScriptData(state: PageState): string {
  return JSON.stringify(state).replaceAll("<", "\\u003c");
}
