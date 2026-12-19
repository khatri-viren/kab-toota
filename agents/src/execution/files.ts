import { createHash, randomBytes } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { chmod, lstat, mkdir, open, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { SandboxError } from "./types.js";

export function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Resolves `segments` against `base`, refusing any result outside `base`. */
export function within(base: string, ...segments: string[]): string {
  const root = resolve(base);
  const path = resolve(root, ...segments);
  if (path !== root && !path.startsWith(`${root}${sep}`)) {
    throw new Error(`${path} is outside ${root}`);
  }
  return path;
}

export async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** Flushes a finished temporary file and renames it into place. */
export async function publish(temporary: string, path: string): Promise<void> {
  const file = await open(temporary, "r");
  try {
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(temporary, path);
  const dir = await open(dirname(path), "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}

export async function atomicWrite(path: string, data: string | Buffer): Promise<void> {
  const temporary = `${path}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    const file = await open(temporary, "wx", 0o600);
    try {
      await file.writeFile(data);
    } finally {
      await file.close();
    }
    await publish(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

type Visit = (path: string, file?: { data: Buffer; executable: boolean }) => Promise<void>;

/** Digest over every path, executable bit and content. Anything but files and folders is refused. */
async function digestTree(root: string, maxBytes: number, visit?: Visit): Promise<string> {
  const entries: unknown[] = [];
  let total = 0;
  const walk = async (parent: string): Promise<void> => {
    for (const name of (await readdir(join(root, parent))).sort()) {
      const path = join(parent, name);
      const info = await lstat(join(root, path));
      if (info.isDirectory()) {
        entries.push([path]);
        await visit?.(path);
        await walk(path);
        continue;
      }
      if (!info.isFile()) throw new Error(`${path} is not a regular file`);
      const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
      const file = await open(join(root, path), flags);
      try {
        const opened = await file.stat();
        total += opened.size;
        if (!opened.isFile() || total > maxBytes) throw new Error(`${path} is unsafe or too large`);
        const data = await file.readFile();
        const executable = (opened.mode & 0o111) !== 0;
        entries.push([path, executable, sha256(data)]);
        await visit?.(path, { data, executable });
      } finally {
        await file.close();
      }
    }
  };
  if (!(await lstat(root)).isDirectory()) throw new Error("Case files must be a real directory");
  await walk("");
  return sha256(JSON.stringify(entries));
}

/** Copies approved case files to `<store>/<digest>` and returns the digest. */
export async function snapshotCase(
  source: string,
  store: string,
  maxBytes: number,
): Promise<string> {
  const temporary = join(store, `${randomBytes(8).toString("hex")}.tmp`);
  try {
    await mkdir(temporary);
    // The container user may not own these files, so they are readable by all. The state
    // directory above them is private.
    await chmod(temporary, 0o755);
    const digest = await digestTree(source, maxBytes, async (path, file) => {
      const target = join(temporary, path);
      if (!file) {
        await mkdir(target);
        await chmod(target, 0o755);
        return;
      }
      const copy = await open(target, "wx", 0o600);
      try {
        await copy.writeFile(file.data);
        await copy.chmod(file.executable ? 0o555 : 0o444);
      } finally {
        await copy.close();
      }
    });
    const target = join(store, digest);
    if (!(await exists(target))) await rename(temporary, target);
    await verifyCase(target, digest, maxBytes);
    return digest;
  } catch (error) {
    if (error instanceof SandboxError) throw error;
    throw new SandboxError("invalid_input", "Case files could not be copied safely", {
      cause: error,
    });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function verifyCase(dir: string, digest: string, maxBytes: number): Promise<void> {
  let actual: string | undefined;
  try {
    actual = await digestTree(dir, maxBytes);
  } catch (error) {
    throw new SandboxError("invalid_input", "Approved case files are unreadable", { cause: error });
  }
  if (actual !== digest) {
    throw new SandboxError("invalid_input", "Approved case files changed after they were saved");
  }
}

/**
 * BusyBox tar silently misnames entries that need per-file pax headers (very long names), which
 * would build a different tree than the commit. Refuse those, and truncated archives.
 */
export async function checkSourceTar(path: string, maxBytes: number): Promise<void> {
  const { size } = await stat(path);
  if (size > maxBytes) throw new SandboxError("setup_failed", "Source archive is too large");
  const file = await open(path, "r");
  try {
    const header = Buffer.alloc(512);
    for (let offset = 0; ; ) {
      const { bytesRead } = await file.read(header, 0, 512, offset);
      const length = Number.parseInt(header.toString("latin1", 124, 136), 8);
      if (bytesRead === 512 && header.every((byte) => byte === 0)) return;
      if (bytesRead !== 512 || !(length >= 0)) {
        throw new SandboxError("setup_failed", "Source archive is malformed");
      }
      if (header[156] === 0x78) {
        throw new SandboxError("setup_failed", "Source archive has unsupported extended headers");
      }
      offset += 512 + Math.ceil(length / 512) * 512;
    }
  } finally {
    await file.close();
  }
}

export const TAR_BLOCK = 65536;

/** Streams files back to back, each zero-padded (valid in tar) to a whole number of blocks. */
export async function* concatTars(paths: string[]): AsyncGenerator<Buffer> {
  for (const path of paths) {
    let size = 0;
    for await (const chunk of createReadStream(path)) {
      size += chunk.length;
      yield chunk;
    }
    if (size % TAR_BLOCK > 0) yield Buffer.alloc(TAR_BLOCK - (size % TAR_BLOCK));
  }
}
