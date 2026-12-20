import type { JSX } from "hono/jsx/jsx-runtime";
import type { PairingResult } from "@/t3/pairing.ts";
import { PostForm } from "./post-form.tsx";

export function pairingPage(result: PairingResult | null): JSX.Element {
  return (
    <>
      <h1>Link this browser</h1>
      <p class="lead">
        T3 Code asks every browser to pair once. This creates a one-time pairing link for the agent.
      </p>
      <PostForm action="/_obrador/pair">
        <button class="primary">Create pairing link</button>
      </PostForm>
      {result === null ? null : result.kind === "link" ? (
        <section class="card">
          <h2>Your link</h2>
          <p class="link-box">
            <a href={result.url} target="_blank" rel="noopener">
              {result.url}
            </a>
          </p>
          <p class="lead">It works once. Open it in the browser you want to link.</p>
        </section>
      ) : (
        <section class="card">
          <h2>T3 Code answered</h2>
          <p class="lead">No link was recognized in the answer. This is what T3 Code printed:</p>
          <pre>{result.output}</pre>
        </section>
      )}
    </>
  );
}
