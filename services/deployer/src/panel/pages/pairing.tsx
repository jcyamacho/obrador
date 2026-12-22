import type { JSX } from "hono/jsx/jsx-runtime";
import type { PairingResult } from "@/t3/pairing.ts";

// The control that asked for a pairing link. The answer is shown next to it.
export type PairingAnswer = { askedFrom: "agent-card" | "getting-started"; result: PairingResult };

export function PairingOutcome({ result }: { result: PairingResult }): JSX.Element {
  if (result.kind === "link") {
    return (
      <>
        <p class="link-box">
          <a href={result.url} target="_blank" rel="noopener">
            {result.url}
          </a>
        </p>
        <p>It works once. Open it in the browser you want to link.</p>
      </>
    );
  }
  return (
    <>
      <p>No link was recognized. This is what T3 Code printed:</p>
      <pre>{result.output}</pre>
    </>
  );
}
