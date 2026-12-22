import type { JSX } from "hono/jsx/jsx-runtime";
import type { PairingResult } from "@/t3/pairing.ts";

export function PairingOutcome({ result }: { result: PairingResult }): JSX.Element {
  if (result.kind === "link") {
    return (
      <>
        <p class="link-box">
          <a href={result.url} target="_blank" rel="noopener">
            {result.url}
          </a>
        </p>
        <p>It works once. Open it on the device you want to link.</p>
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
