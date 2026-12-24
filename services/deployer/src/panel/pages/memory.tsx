import type { JSX } from "hono/jsx/jsx-runtime";
import type { PartsMemory } from "@/process/memory.ts";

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

export function MemoryBlock({ memory, agentRunning }: MemoryView): JSX.Element {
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
