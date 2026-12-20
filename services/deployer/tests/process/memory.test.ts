import assert from "node:assert/strict";
import { test } from "bun:test";
import { sumMemory } from "@/process/memory.ts";

const MEBIBYTE = 1024 * 1024;

// What `ps -eo user:32,pgid,rss --no-headers` prints: user, process group and resident KiB.
const PS_OUTPUT = `
root                 1   1024
obrador            132  40960
obrador            144  71680
app                267  51200
agent              520 409600
agent             1024  20480
agent             1198 430080
agent             1198   6144
`;

test("memory is added up for each part, and the preview is told apart by its process group", () => {
  const memory = sumMemory(PS_OUTPUT, 1198);

  assert.deepEqual(memory, {
    website: 50 * MEBIBYTE,
    agent: 420 * MEBIBYTE,
    preview: 426 * MEBIBYTE,
    services: 111 * MEBIBYTE,
  });
});

test("without a running preview, every process of the agent's user counts for the agent", () => {
  const memory = sumMemory(PS_OUTPUT, null);

  assert.equal(memory.preview, 0);
  assert.equal(memory.agent, 846 * MEBIBYTE);
});

test("lines that are not processes are skipped", () => {
  const memory = sumMemory("USER PGID RSS\n\nagent 5 abc\napp 7 1024\n", null);

  assert.deepEqual(memory, { website: MEBIBYTE, agent: 0, preview: 0, services: 0 });
});
