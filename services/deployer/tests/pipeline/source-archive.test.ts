import assert from "node:assert/strict";
import { test } from "bun:test";
import { archiveName, projectName } from "@/pipeline/source-archive.ts";
import { SHA_A } from "../helpers.ts";

const HOST = "app.example.com";

test("the project name comes from the site name, in characters that are safe in a file name", () => {
  assert.equal(projectName("Ñandú & Café", HOST), "nandu-cafe");
  assert.equal(projectName(`  "../My\r\nSite"; rm `, HOST), "my-site-rm");
});

test("without a usable site name the project name comes from the host", () => {
  assert.equal(projectName(undefined, HOST), "app-example-com");
  assert.equal(projectName("日本語", HOST), "app-example-com");
  assert.equal(projectName(undefined, "localhost:8080"), "localhost-8080");
});

test("a long project name is cut and does not end with a hyphen", () => {
  const name = projectName(`${"a".repeat(59)} ${"b".repeat(300)}`, HOST);

  assert.equal(name, "a".repeat(59));
});

test("the archive name has the date in UTC and the commit as the panel shows it", () => {
  const now = new Date("2026-12-27T23:30:00.000-05:00");

  assert.equal(archiveName("my-site", now, SHA_A), "my-site-2026-12-28-aaaaaaaaaa");
});
