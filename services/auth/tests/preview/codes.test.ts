import assert from "node:assert/strict";
import { test } from "bun:test";
import { createCodeStore } from "@/preview/codes.ts";

test("a code expires after a minute", () => {
  let now = 0;
  const codes = createCodeStore(() => now);
  const inTime = codes.issue("session-1");
  const late = codes.issue("session-2");

  now = 59_999;
  assert.equal(codes.redeem(inTime), "session-1");
  now = 60_000;
  assert.equal(codes.redeem(late), null);
});
