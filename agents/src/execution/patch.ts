// Applies a Fixer's unified diffs to a source tar as plain text, on the host. Nothing is executed:
// every diff is parsed and checked before any byte of the result is written.

import { open, stat } from "node:fs/promises";
import { SandboxError } from "./types.js";

/** The only paths a diff may touch. */
export interface PatchTargets {
  source: string;
  test: string;
}

export interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: [" " | "-" | "+", string][];
}

export interface FileDiff {
  path: string;
  /** From /dev/null: the file must not exist yet. */
  created: boolean;
  hunks: Hunk[];
}

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const HUNK = /^@@ -(\d{1,9})(?:,(\d{1,9}))? \+(\d{1,9})(?:,(\d{1,9}))? @@(?: .*)?$/;
const INDEX = /^index [a-f0-9]{7,64}\.\.[a-f0-9]{7,64}(?: 100644)?$/;

function refuse(message: string): never {
  throw new SandboxError("invalid_input", `Patch refused: ${message}`);
}

/** A plain relative path: no absolute, empty, `.`, `..` or `.git` segments, nor odd characters. */
export function safePath(path: string): boolean {
  if (path.length === 0 || path.length > 255 || path.startsWith("/")) return false;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
  if (/[\u0000-\u001f\u007f\\"]/.test(path)) return false;
  return path.split("/").every((s) => s !== "" && s !== "." && s !== ".." && s !== ".git");
}

/** Parses a diff of exactly one file, which must be `targets.source` or `targets.test`. */
export function parseDiff(diff: string, targets: PatchTargets): FileDiff {
  if (diff.length === 0 || !diff.endsWith("\n")) refuse("a diff must end with a newline");
  const rows = diff.slice(0, -1).split("\n");
  let at = 0;
  let gitPath: string | undefined;
  const git = /^diff --git a\/(\S+) b\/(\S+)$/.exec(rows[0]);
  if (git) {
    if (git[1] !== git[2]) refuse("renames are not allowed");
    gitPath = git[1];
    at++;
  }
  const created = rows[at] === "new file mode 100644";
  if (created) at++;
  if (INDEX.test(rows[at] ?? "")) at++;
  const from = rows[at++] ?? "";
  const to = rows[at++] ?? "";
  if (!to.startsWith("+++ b/")) refuse("expected a `+++ b/<path>` header");
  const path = to.slice(6);
  if (!safePath(path)) refuse("unsafe path");
  if (path !== targets.source && path !== targets.test) refuse("the path is not approved");
  if (gitPath !== undefined && gitPath !== path) refuse("headers name different paths");
  if (from === "--- /dev/null") {
    if (path !== targets.test) refuse("only the test file may be created");
  } else if (created || from !== `--- a/${path}`) {
    refuse("headers name different paths");
  }

  const hunks: Hunk[] = [];
  let nextOld = 0;
  while (at < rows.length) {
    const match = HUNK.exec(rows[at++]);
    if (!match) refuse("expected a hunk header");
    const [oldStart, oldCount, newStart, newCount] = [1, 2, 3, 4].map((i) =>
      match[i] === undefined ? 1 : Number(match[i]),
    );
    const first = oldCount === 0 ? oldStart : oldStart - 1;
    if (first < nextOld || (oldCount > 0 && oldStart === 0)) refuse("hunks overlap");
    nextOld = first + oldCount;
    const hunk: Hunk = { oldStart, oldCount, newStart, newCount, lines: [] };
    let seenOld = 0;
    let seenNew = 0;
    while (seenOld < oldCount || seenNew < newCount) {
      if (at >= rows.length) refuse("a hunk is truncated");
      const row = rows[at++];
      // Some tools strip the space from an empty context line.
      const kind = row === "" ? " " : row[0];
      if (kind !== " " && kind !== "-" && kind !== "+") refuse("unsupported hunk line");
      if (kind !== "+") seenOld++;
      if (kind !== "-") seenNew++;
      hunk.lines.push([kind, row.slice(1)]);
    }
    if (seenOld !== oldCount || seenNew !== newCount) refuse("hunk counts do not match");
    if (!hunk.lines.some(([kind]) => kind !== " ")) refuse("a hunk changes nothing");
    hunks.push(hunk);
  }
  if (hunks.length === 0) refuse("the diff has no hunks");
  if (from === "--- /dev/null") {
    const [only] = hunks;
    if (hunks.length !== 1 || only.oldStart !== 0 || only.oldCount !== 0) {
      refuse("a new file must be one hunk from line 0");
    }
  }
  return { path, created: from === "--- /dev/null", hunks };
}

/** Applies hunks exactly where they say: no offset, no fuzz. `content` is undefined if absent. */
export function applyDiff(content: string | undefined, diff: FileDiff): string {
  if (diff.created !== (content === undefined)) {
    refuse(diff.created ? `${diff.path} already exists` : `${diff.path} does not exist`);
  }
  const text = content ?? "";
  const finalNewline = text === "" || text.endsWith("\n");
  const lines = text === "" ? [] : (finalNewline ? text.slice(0, -1) : text).split("\n");
  const out: string[] = [];
  let pos = 0;
  for (const hunk of diff.hunks) {
    const first = hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart - 1;
    if (first < pos || first + hunk.oldCount > lines.length) refuse("a hunk is out of range");
    // Without a "\ No newline" marker, a diff cannot express edits at an unterminated end.
    if (!finalNewline && first + hunk.oldCount === lines.length) {
      refuse("the file has no final newline");
    }
    out.push(...lines.slice(pos, first));
    if (hunk.newStart !== out.length + (hunk.newCount > 0 ? 1 : 0)) {
      refuse("a hunk's new position does not match");
    }
    let at = first;
    for (const [kind, line] of hunk.lines) {
      if (kind !== "+" && lines[at++] !== line) refuse(`a hunk does not apply to ${diff.path}`);
      if (kind !== "-") out.push(line);
    }
    pos = at;
  }
  out.push(...lines.slice(pos));
  if (out.length === 0) return "";
  return `${out.join("\n")}${finalNewline ? "\n" : ""}`;
}

const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function decode(data: Buffer, path: string): string {
  try {
    return decoder.decode(data);
  } catch {
    return refuse(`${path} is not UTF-8 text`);
  }
}

// Tar layout (POSIX ustar). git archive writes a global pax header first, which is kept as is.
const BLOCK = 512;
const blocks = (size: number) => Math.ceil(size / BLOCK) * BLOCK;

function field(header: Buffer, from: number, length: number): string {
  const raw = header.subarray(from, from + length);
  const end = raw.indexOf(0);
  return raw.toString("utf8", 0, end < 0 ? length : end);
}

function entryName(header: Buffer): string {
  const name = field(header, 0, 100);
  const prefix = header.toString("latin1", 257, 262) === "ustar" ? field(header, 345, 155) : "";
  let full = (prefix ? `${prefix}/${name}` : name).replace(/^(\.\/)+/, "");
  while (full.endsWith("/")) full = full.slice(0, -1);
  return full;
}

function seal(header: Buffer): Buffer {
  header.fill(0x20, 148, 156);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "latin1");
  return header;
}

function withSize(original: Buffer, size: number): Buffer {
  const header = Buffer.from(original);
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "latin1");
  return seal(header);
}

function newHeader(path: string, type: "0" | "5", size: number, mtime: number): Buffer {
  const header = Buffer.alloc(BLOCK);
  let name = path;
  let prefix = "";
  if (Buffer.byteLength(path) > 100) {
    const split = path.lastIndexOf("/", 155);
    name = path.slice(split + 1);
    prefix = path.slice(0, Math.max(split, 0));
    if (split <= 0 || Buffer.byteLength(name) > 100 || Buffer.byteLength(prefix) > 155) {
      refuse(`${path} is too long for the archive`);
    }
  }
  header.write(type === "5" ? `${name}/` : name, 0);
  header.write(`${type === "5" ? "0000755" : "0000644"}\0`, 100, "latin1");
  header.write("0000000\0" + "0000000\0", 108, "latin1");
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "latin1");
  header.write(`${mtime.toString(8).padStart(11, "0")}\0`, 136, "latin1");
  header.write(type, 156, "latin1");
  header.write("ustar\u000000", 257, "latin1");
  header.write(prefix, 345);
  return seal(header);
}

const ancestors = (path: string) =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, i, parts) => parts.slice(0, i + 1).join("/"));

/**
 * Writes `base` to `destination` with `diffs` applied in order. Refused unless every patched path
 * is a regular file (or absent, for a created test) beneath real directories in `base`.
 */
export async function patchTree(
  base: string,
  destination: string,
  diffs: readonly FileDiff[],
  maxBytes: number,
): Promise<void> {
  if ((await stat(base)).size > maxBytes) refuse("the source archive is too large");
  const paths = new Set(diffs.map((diff) => diff.path));
  const watched = new Set([...paths].flatMap((path) => [path, ...ancestors(path)]));
  const input = await open(base, "r");
  const found = new Map<string, { type: string; offset: number; data?: Buffer }>();
  const header = Buffer.alloc(BLOCK);
  let end = -1;
  let mtime = 0;
  try {
    // First pass: find every entry the diffs depend on.
    for (let offset = 0; ; ) {
      const { bytesRead } = await input.read(header, 0, BLOCK, offset);
      if (bytesRead === BLOCK && header.every((byte) => byte === 0)) {
        end = offset;
        break;
      }
      const size = Number.parseInt(header.toString("latin1", 124, 136), 8);
      if (bytesRead !== BLOCK || !(size >= 0)) refuse("the source archive is malformed");
      const type = String.fromCharCode(header[156] || 0x30);
      if ("xLK".includes(type)) refuse("the source archive has unsupported extended headers");
      if (type !== "g") {
        const name = entryName(header);
        mtime = Math.max(mtime, Number.parseInt(header.toString("latin1", 136, 148), 8) || 0);
        if (watched.has(name)) {
          if (found.has(name)) refuse(`${name} appears twice in the archive`);
          let data: Buffer | undefined;
          if (paths.has(name) && type === "0") {
            if (size > MAX_FILE_BYTES) refuse(`${name} is too large to patch`);
            data = Buffer.alloc(size);
            const { bytesRead: read } = await input.read(data, 0, size, offset + BLOCK);
            if (read !== size) refuse("the source archive is truncated");
          }
          found.set(name, { type, offset, data });
        }
      }
      offset += BLOCK + blocks(size);
    }

    const contents = new Map<string, string | undefined>();
    for (const path of paths) {
      for (const parent of ancestors(path)) {
        const entry = found.get(parent);
        if (entry && entry.type !== "5") refuse(`${parent} is not a directory`);
      }
      const entry = found.get(path);
      if (entry && entry.type !== "0") refuse(`${path} is not a regular file`);
      contents.set(path, entry?.data ? decode(entry.data, path) : undefined);
    }
    for (const diff of diffs) contents.set(diff.path, applyDiff(contents.get(diff.path), diff));

    // Second pass: copy the archive, replacing patched files in place and appending new ones.
    const output = await open(destination, "wx", 0o600);
    try {
      const write = async (data: Buffer) => {
        await output.write(data);
      };
      const replaced = new Map(
        [...paths].flatMap((path) => {
          const entry = found.get(path);
          return entry ? [[entry.offset, path] as const] : [];
        }),
      );
      const chunk = Buffer.alloc(64 * 1024);
      for (let offset = 0; offset < end; ) {
        await input.read(header, 0, BLOCK, offset);
        const size = Number.parseInt(header.toString("latin1", 124, 136), 8);
        const next = offset + BLOCK + blocks(size);
        const path = replaced.get(offset);
        if (path !== undefined) {
          const data = Buffer.from(contents.get(path) ?? "");
          await write(withSize(header, data.length));
          await write(Buffer.concat([data, Buffer.alloc(blocks(data.length) - data.length)]));
        } else {
          for (let at = offset; at < next; ) {
            const { bytesRead } = await input.read(chunk, 0, Math.min(chunk.length, next - at), at);
            if (bytesRead === 0) refuse("the source archive is truncated");
            await write(chunk.subarray(0, bytesRead));
            at += bytesRead;
          }
        }
        offset = next;
      }
      const madeDirs = new Set<string>();
      for (const path of paths) {
        if (found.has(path)) continue;
        for (const parent of ancestors(path)) {
          if (found.has(parent) || madeDirs.has(parent)) continue;
          madeDirs.add(parent);
          await write(newHeader(parent, "5", 0, mtime));
        }
        const data = Buffer.from(contents.get(path) ?? "");
        await write(newHeader(path, "0", data.length, mtime));
        await write(Buffer.concat([data, Buffer.alloc(blocks(data.length) - data.length)]));
      }
      await write(Buffer.alloc(2 * BLOCK));
    } finally {
      await output.close();
    }
  } finally {
    await input.close();
  }
  if ((await stat(destination)).size > maxBytes) refuse("the patched archive is too large");
}
