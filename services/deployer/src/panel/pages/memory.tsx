import { raw } from "hono/html";
import type { JSX } from "hono/jsx/jsx-runtime";
import BASE from "@/panel/base.css" with { type: "text" };
import type { PartsMemory } from "@/process/memory.ts";
import STYLES from "./memory.css" with { type: "text" };

const REFRESH_SECONDS = 5;

function megabytesOf(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

type Part = "website" | "agent" | "preview" | "services";

const PART_NAMES: Array<[Part, string]> = [
  ["website", "Website"],
  ["agent", "Agent"],
  ["preview", "Preview"],
  ["services", "Obrador's services"],
];

type MemoryView = { memory: PartsMemory | null; agentRunning: boolean };

function MemoryBlock({ memory, agentRunning }: MemoryView): JSX.Element {
  if (memory === null) {
    return (
      <section class="memory" aria-label="Memory in use">
        <p class="memory-none">The memory in use cannot be read right now.</p>
      </section>
    );
  }

  const total = memory.website + memory.agent + memory.preview + memory.services;
  return (
    <section class="memory" aria-label="Memory in use">
      <p class="memory-head">
        <strong>Memory in use: {megabytesOf(total)}</strong>
        {agentRunning ? (
          <span>Stopping the agent frees about {megabytesOf(memory.agent)}.</span>
        ) : null}
      </p>
      <div class="memory-bar" aria-hidden="true">
        {PART_NAMES.map(([part]) => (
          <span class={`of-${part}`} style={`--share: ${memory[part]}`}></span>
        ))}
      </div>
      <ul class="memory-key">
        {PART_NAMES.map(([part, name]) => (
          <li class={`of-${part}`}>
            {name} {megabytesOf(memory[part])}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MemoryFrame(): JSX.Element {
  return <iframe class="memory-frame" src="/_obrador/memory" title="Memory in use"></iframe>;
}

// The memory figures as a document of their own. The overview shows it in a frame, and the
// document reloads itself, so the figures stay current while the page around them stays put.
export function memoryDocument(view: MemoryView): JSX.Element {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="robots" content="noindex" />
        <meta http-equiv="refresh" content={String(REFRESH_SECONDS)} />
        <title>Memory in use</title>
        <style>
          {raw(BASE)}
          {raw(STYLES)}
        </style>
      </head>
      <body>
        <MemoryBlock memory={view.memory} agentRunning={view.agentRunning} />
      </body>
    </html>
  );
}
