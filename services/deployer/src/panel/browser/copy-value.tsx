import type { JSX } from "hono/jsx/jsx-runtime";
import { useRef } from "hono/jsx/dom";
import { effect, signal } from "hono/jsx/signal";
import { CheckIcon, CopyIcon } from "@/panel/pages/icons.tsx";

const SHOWN_FOR_MS = 2000;

type Result = "copied" | "selected";

const MESSAGES: Record<Result, string> = { copied: "Copied", selected: "Selected" };

async function copy(value: string, element: HTMLElement | null): Promise<Result> {
  try {
    await navigator.clipboard.writeText(value);
    return "copied";
  } catch {
    // A browser gives no clipboard to a page served over plain HTTP, and an admin can deny it.
    if (element !== null) getSelection()?.selectAllChildren(element);
    return "selected";
  }
}

type CopyValueProps = { value: string; label: string };

// A value with the button that copies it.
export function CopyValue({ value, label }: CopyValueProps): JSX.Element {
  const text = useRef<HTMLElement>(null);
  const result = signal<Result | null>(null);

  effect(() => {
    if (result.value === null) return;
    const timer = setTimeout(() => {
      result.value = null;
    }, SHOWN_FOR_MS);
    return () => clearTimeout(timer);
  });

  async function onClick(): Promise<void> {
    result.value = await copy(value, text.current);
  }

  return (
    <>
      <code ref={text}>{value}</code>
      <span class="copy">
        <button
          type="button"
          class="copy-button"
          aria-label={label}
          data-state={result.value ?? undefined}
          onClick={onClick}
        >
          {result.value === "copied" ? <CheckIcon /> : <CopyIcon />}
        </button>
        <span class="copy-status" role="status">
          {result.value === null ? "" : MESSAGES[result.value]}
        </span>
      </span>
    </>
  );
}
