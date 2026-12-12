// A strict reader for the archive that carries a build from the agent's directory to the release.
// The archive is untrusted input: this module only indexes it, and accepts nothing beyond plain
// files, directories and links.

const BLOCK = 512;
const MAX_ENTRIES = 500_000;
const MAX_EXTENDED_HEADER = 1024 * 1024;

export type TarEntry =
  | { type: "directory"; path: string }
  | { type: "file"; path: string; size: number; executable: boolean; offset: number }
  | { type: "symlink"; path: string; target: string }
  | { type: "hardlink"; path: string; target: string };

export type ByteReader = (position: number, length: number) => Promise<Buffer>;

export class TarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TarError";
  }
}

// Returns the path as clean segments joined by `/`, or null when it could leave the target
// directory.
export function normalizeEntryPath(name: string): string | null {
  if (name.startsWith("/") || name.includes("\0")) return null;
  const segments = name.split("/").filter((segment) => segment !== "" && segment !== ".");
  if (segments.length === 0 || segments.includes("..")) return null;
  return segments.join("/");
}

function text(block: Buffer, start: number, length: number): string {
  const field = block.subarray(start, start + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? length : end).toString("utf8");
}

function octal(block: Buffer, start: number, length: number): number {
  const raw = text(block, start, length).trim();
  if (raw === "") return 0;
  if (!/^[0-7]+$/.test(raw)) throw new TarError("The archive has a header with an invalid number.");
  return Number.parseInt(raw, 8);
}

// pax records look like "<length> <key>=<value>\n", where length counts the whole record.
export function parsePaxRecords(data: Buffer): Map<string, string> {
  const records = new Map<string, string>();
  let position = 0;

  while (position < data.length) {
    const space = data.indexOf(0x20, position);
    if (space === -1) break;
    const length = Number(data.subarray(position, space).toString("latin1"));
    if (!Number.isInteger(length) || length <= space - position + 1) {
      throw new TarError("The archive has an invalid extended header.");
    }

    const record = data.subarray(space + 1, position + length - 1).toString("utf8");
    const equals = record.indexOf("=");
    if (equals > 0) records.set(record.slice(0, equals), record.slice(equals + 1));
    position += length;
  }
  return records;
}

type Overrides = { path?: string; linkpath?: string; size?: number };

function paddedSize(size: number): number {
  return Math.ceil(size / BLOCK) * BLOCK;
}

export async function readTarEntries(read: ByteReader, archiveSize: number): Promise<TarEntry[]> {
  const entries: TarEntry[] = [];
  let position = 0;
  let overrides: Overrides = {};

  while (position + BLOCK <= archiveSize) {
    const header = await read(position, BLOCK);
    if (header.length < BLOCK) throw new TarError("The archive is truncated.");
    if (header.every((byte) => byte === 0)) break;
    position += BLOCK;

    const isPosix = header.toString("latin1", 257, 265) === "ustar\u000000";
    const prefix = isPosix ? text(header, 345, 155) : "";
    const shortName = text(header, 0, 100);
    const headerName = prefix === "" ? shortName : `${prefix}/${shortName}`;
    const type = String.fromCharCode(header[156] ?? 0);
    const size = overrides.size ?? octal(header, 124, 12);
    if ((header[124] ?? 0) >= 0x80)
      throw new TarError("The archive has an entry that is too large.");
    const dataOffset = position;

    const isExtension = type === "x" || type === "g" || type === "L" || type === "K";
    if (isExtension) {
      if (size > MAX_EXTENDED_HEADER) throw new TarError("The archive has an oversized header.");
      const data = await read(dataOffset, size);
      position += paddedSize(size);

      if (type === "x") {
        const records = parsePaxRecords(data);
        const paxSize = records.get("size");
        overrides = {
          ...overrides,
          ...(records.has("path") ? { path: records.get("path") as string } : {}),
          ...(records.has("linkpath") ? { linkpath: records.get("linkpath") as string } : {}),
          ...(paxSize === undefined ? {} : { size: Number(paxSize) }),
        };
      }
      if (type === "L") overrides = { ...overrides, path: text(data, 0, data.length) };
      if (type === "K") overrides = { ...overrides, linkpath: text(data, 0, data.length) };
      continue;
    }

    const name = overrides.path ?? headerName;
    const linkName = overrides.linkpath ?? text(header, 157, 100);
    overrides = {};

    const path = normalizeEntryPath(name);
    if (path === null)
      throw new TarError(`The archive has an unsafe path: ${JSON.stringify(name)}.`);
    if (!Number.isSafeInteger(size) || size < 0)
      throw new TarError("The archive has an invalid size.");

    if (type === "0" || type === "\0" || type === "7") {
      if (dataOffset + size > archiveSize) throw new TarError("The archive is truncated.");
      const executable = (octal(header, 100, 8) & 0o111) !== 0;
      entries.push({ type: "file", path, size, executable, offset: dataOffset });
      position += paddedSize(size);
    } else if (type === "5") {
      entries.push({ type: "directory", path });
    } else if (type === "2") {
      entries.push({ type: "symlink", path, target: linkName });
    } else if (type === "1") {
      entries.push({ type: "hardlink", path, target: linkName });
    } else {
      throw new TarError(`The archive has an entry of unsupported type at ${path}.`);
    }

    if (entries.length > MAX_ENTRIES) throw new TarError("The archive has too many entries.");
  }

  return entries;
}
