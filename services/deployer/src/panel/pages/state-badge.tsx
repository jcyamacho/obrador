import type { JSX } from "hono/jsx/jsx-runtime";

export type Visual = "active" | "healthy" | "failed" | "pending" | "stopped";

// Each state has its own color and its own shape, so it reads without the label and without
// color vision: filled disc with a ring (active), open ring (healthy), solid square with a cross
// (failed), dashed diamond (pending), open square (stopped).
const MARKS: Record<Visual, () => JSX.Element> = {
  active: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" stroke-width="2" />
      <circle cx="10" cy="10" r="5" fill="currentColor" />
    </svg>
  ),
  healthy: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="2" />
    </svg>
  ),
  failed: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="2" y="2" width="16" height="16" rx="2" fill="currentColor" />
      <path
        d="M6.5 6.5l7 7m0-7l-7 7"
        stroke="var(--surface)"
        stroke-width="2.2"
        stroke-linecap="round"
      />
    </svg>
  ),
  pending: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M10 1.5L18.5 10 10 18.5 1.5 10z"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-dasharray="3.2 2.4"
      />
      <circle cx="10" cy="10" r="2" fill="currentColor" />
    </svg>
  ),
  stopped: () => (
    <svg class="mark" viewBox="0 0 20 20" aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="12"
        height="12"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
      />
    </svg>
  ),
};

const LABELS: Record<Visual, string> = {
  active: "Live",
  healthy: "Earlier",
  failed: "Failed",
  pending: "Awaiting approval",
  stopped: "Stopped",
};

export function StateBadge({ visual, label }: { visual: Visual; label?: string }): JSX.Element {
  const Mark = MARKS[visual];
  return (
    <span class={`state state-${visual}`}>
      <Mark />
      <span>{label ?? LABELS[visual]}</span>
    </span>
  );
}
