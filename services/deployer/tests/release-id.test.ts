import assert from "node:assert/strict";
import { test } from "bun:test";
import { parseBackupName } from "../src/db/backup.ts";
import { isReleaseId, parseReleaseId } from "../src/release-id.ts";
import { SHA_A } from "./helpers.ts";

test("a release id is 'seed' or a full lowercase commit SHA", () => {
  assert.equal(isReleaseId("seed"), true);
  assert.equal(isReleaseId(SHA_A), true);
  assert.equal(isReleaseId("0123456789abcdef0123456789abcdef01234567"), true);
});

test("anything that could change a path or a command is not a release id", () => {
  const rejected = [
    "",
    "Seed",
    "abc123",
    SHA_A.toUpperCase(),
    `${SHA_A}0`,
    SHA_A.slice(1),
    `../${SHA_A}`,
    `${SHA_A}/..`,
    `${SHA_A}\n`,
    ` ${SHA_A}`,
    "--upload-pack=x",
    "seed; rm -rf /",
    "g".repeat(40),
    undefined,
    null,
    42,
    [SHA_A],
  ];

  for (const value of rejected) assert.equal(isReleaseId(value), false, JSON.stringify(value));
  assert.throws(() => parseReleaseId("../seed"));
});

test("backup names are accepted only in the two known shapes", () => {
  assert.deepEqual(parseBackupName(`pre-${SHA_A}.db.gz`), {
    kind: "pre-migration",
    release: SHA_A,
  });
  assert.deepEqual(parseBackupName("pre-seed.db.gz"), { kind: "pre-migration", release: "seed" });
  assert.deepEqual(parseBackupName("daily/app_prod-2026-03-01.db.gz"), {
    kind: "daily",
    database: "app_prod",
    date: "2026-03-01",
  });

  for (const name of [
    "../secrets/secrets.json",
    "pre-abc.db.gz",
    "daily/../x.db.gz",
    "daily/app_dev-2026-03-01.db.gz",
    "pre-seed.db.gz/",
    "pre-seed.sql.gz",
  ]) {
    assert.equal(parseBackupName(name), null, name);
  }
});
