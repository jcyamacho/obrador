import type { JSX } from "hono/jsx/jsx-runtime";

export function WaitingCount({ waiting }: { waiting: number }): JSX.Element | null {
  if (waiting === 0) return null;
  return (
    <span class="count">
      {waiting}
      <span class="for-readers"> awaiting approval</span>
    </span>
  );
}

type WaitingAlertProps = {
  waiting: number;
  // How many times the number grew while the page was open.
  arrivals: number;
};

// A page starts without the message, because its menu already shows the number. The key makes each
// arrival a new message, so its animation starts again.
export function WaitingAlert({ waiting, arrivals }: WaitingAlertProps): JSX.Element | null {
  if (waiting === 0 || arrivals === 0) return null;
  return (
    <p key={arrivals} class="toast waiting">
      A change waits for your approval. <a href="/_obrador/approvals">Review it</a>
    </p>
  );
}
