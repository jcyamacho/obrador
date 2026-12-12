import assert from "node:assert/strict";
import {
  existsSync,
  linkSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import { openUntrustedFile, UntrustedFileError } from "../src/files.ts";
import { PackageError, packageRelease, validateReleaseEntries } from "../src/pipeline/package.ts";
import {
  normalizeEntryPath,
  readTarEntries,
  type TarEntry,
  TarError,
} from "../src/pipeline/tar.ts";
import { SHA_A, tempDir } from "./helpers.ts";

type Member = { name: string; type?: string; data?: string; link?: string; mode?: number };

function field(block: Buffer, offset: number, length: number, value: string): void {
  block.write(value.slice(0, length), offset, "utf8");
}

// Builds a ustar archive by hand so a test can include members that tar itself refuses to write.
function tarOf(members: Member[]): Buffer {
  const blocks: Buffer[] = [];

  for (const member of members) {
    const data = Buffer.from(member.data ?? "");
    const header = Buffer.alloc(512);
    field(header, 0, 100, member.name);
    field(header, 100, 8, `${(member.mode ?? 0o644).toString(8).padStart(7, "0")}\0`);
    field(header, 124, 12, `${data.length.toString(8).padStart(11, "0")}\0`);
    field(header, 156, 1, member.type ?? "0");
    field(header, 157, 100, member.link ?? "");
    field(header, 257, 8, "ustar\u000000");

    const padding = Buffer.alloc((512 - (data.length % 512)) % 512);
    blocks.push(header, data, padding);
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

function entriesOf(archive: Buffer): Promise<TarEntry[]> {
  const read = async (position: number, length: number) =>
    archive.subarray(position, position + length);
  return readTarEntries(read, archive.length);
}

const validBuild: Member[] = [
  { name: ".output/", type: "5" },
  { name: ".output/server/index.mjs", data: "// server\n" },
  { name: "drizzle/", type: "5" },
  { name: "drizzle/meta/_journal.json", data: '{"entries":[]}' },
];

async function packageArchive(members: Member[]): Promise<string> {
  const root = tempDir();
  const archive = join(root, "build.tar");
  writeFileSync(archive, tarOf(members));
  await packageRelease({
    archive,
    releasesDir: join(root, "releases"),
    manifest: { id: SHA_A, createdAt: "2026-01-01T00:00:00.000Z" },
  });
  return join(root, "releases");
}

test("entry paths that could leave the release are refused", () => {
  assert.equal(normalizeEntryPath("./.output/server/index.mjs"), ".output/server/index.mjs");
  assert.equal(normalizeEntryPath("drizzle/"), "drizzle");

  for (const name of ["/etc/passwd", "../x", ".output/../../x", "drizzle/..", "", ".", "a\0b"]) {
    assert.equal(normalizeEntryPath(name), null, JSON.stringify(name));
  }
});

test("an archive with a path that climbs out is rejected", async () => {
  const archive = tarOf([{ name: ".output/../../state/releases.json", data: "{}" }]);

  await assert.rejects(entriesOf(archive), TarError);
});

test("device nodes and other special members are rejected", async () => {
  const archive = tarOf([{ name: ".output/dev", type: "3" }]);

  await assert.rejects(entriesOf(archive), TarError);
});

test("a symlink or hard link under drizzle/ rejects the release", async () => {
  for (const type of ["2", "1"]) {
    const members = [
      ...validBuild,
      { name: "drizzle/0001_x.sql", type, link: "/data/secrets/secrets.json" },
    ];

    await assert.rejects(packageArchive(members), PackageError);
  }
});

test("a file placed inside a symlink is rejected before anything is written", async () => {
  const entries = await entriesOf(
    tarOf([
      ...validBuild,
      { name: ".output/public/out", type: "2", link: "/data/state" },
      { name: ".output/public/out/releases.json", data: "{}" },
    ]),
  );

  assert.throws(() => validateReleaseEntries(entries), /inside a symbolic link/);
});

test("members outside .output and drizzle are rejected", async () => {
  await assert.rejects(
    packageArchive([...validBuild, { name: "release.json", data: "{}" }]),
    PackageError,
  );
  await assert.rejects(
    packageArchive([...validBuild, { name: "node_modules/x.js", data: "" }]),
    PackageError,
  );
});

test("a symlink in .output is stored as a link and its target is not read", async () => {
  const releases = await packageArchive([
    ...validBuild,
    { name: ".output/public/secrets", type: "2", link: "/data/secrets/secrets.json" },
  ]);

  const link = join(releases, SHA_A, ".output", "public", "secrets");
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.equal(readlinkSync(link), "/data/secrets/secrets.json");
});

test("setuid and write bits from the build never reach the release", async () => {
  const releases = await packageArchive([
    ...validBuild,
    { name: ".output/server/tool", data: "#!/bin/sh\n", mode: 0o6777 },
    { name: ".output/server/data.bin", data: "x", mode: 0o666 },
  ]);

  const server = join(releases, SHA_A, ".output", "server");
  assert.equal(lstatSync(join(server, "tool")).mode & 0o7777, 0o755);
  assert.equal(lstatSync(join(server, "data.bin")).mode & 0o7777, 0o644);
});

test("a build without a server entry or a migration journal is rejected and leaves nothing behind", async () => {
  const root = tempDir();
  const archive = join(root, "build.tar");
  writeFileSync(
    archive,
    tarOf([
      { name: ".output/", type: "5" },
      { name: "drizzle/", type: "5" },
    ]),
  );
  const releasesDir = join(root, "releases");

  await assert.rejects(
    packageRelease({ archive, releasesDir, manifest: { id: SHA_A, createdAt: "now" } }),
    PackageError,
  );
  assert.deepEqual(readdirSync(releasesDir), []);
});

test("a packaged release contains exactly the build output and a manifest", async () => {
  const releases = await packageArchive(validBuild);

  const release = join(releases, SHA_A);
  assert.deepEqual(readdirSync(release).sort(), [".output", "drizzle", "release.json"]);
  assert.equal(
    readFileSync(join(release, ".output", "server", "index.mjs"), "utf8"),
    "// server\n",
  );
  assert.equal(existsSync(join(releases, `.staging-${SHA_A}`)), false);
});

test("an agent-produced file that is a symlink or has a second hard link is not opened", async () => {
  const root = tempDir();
  const secret = join(root, "secret");
  writeFileSync(secret, "top secret");
  symlinkSync(secret, join(root, "link.tar"));
  linkSync(secret, join(root, "hard.tar"));

  await assert.rejects(openUntrustedFile(join(root, "link.tar"), 1024), UntrustedFileError);
  await assert.rejects(openUntrustedFile(join(root, "hard.tar"), 1024), UntrustedFileError);
});
