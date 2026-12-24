import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import { CancelIcon, StopIcon } from "./icons.tsx";

type ConfirmedActionProps = {
  action: string;
  // The control that asks.
  label: string;
  question: string;
  // The button that confirms.
  confirm: string;
  // What the action causes.
  children: Child;
};

// A control that turns a part off after a confirmation, which covers the card that holds it.
export function ConfirmedAction(props: ConfirmedActionProps): JSX.Element {
  const { action, label, question, confirm, children } = props;
  return (
    <details class="takeover">
      <summary>
        <span class="when-closed">
          <StopIcon />
          {label}
        </span>
        <span class="when-open">
          <CancelIcon />
          Cancel
        </span>
      </summary>
      <form method="post" action={action}>
        <p class="takeover-title">{question}</p>
        <p>{children}</p>
        <button class="danger">
          <StopIcon />
          {confirm}
        </button>
      </form>
    </details>
  );
}
