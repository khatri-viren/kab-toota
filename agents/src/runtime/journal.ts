// Durable single-writer snapshot journal (docs/PLAN.md §13).
//
// Layout: <stateDir>/<runId>/{journal.json, lock, journal.json.<token>.tmp}
//
// - commit() writes a temp file, fsyncs it, renames it over journal.json and
//   fsyncs the directory, so readers see the old or the new snapshot, never a mix.
// - The file is an envelope with run ID, fingerprint, sequence number and a
//   SHA-256 checksum. Anything that does not validate fails closed (throws);
//   the journal never starts over silently.
// - One writer per run: the lock is created atomically (link, fails on EEXIST)
//   and records pid, host and a token. A lock whose owner is a dead process on
//   this host is taken over; any other lock is refused.
//
// Limits: liveness is `kill(pid, 0)`, so a recycled pid can keep a stale lock
// looking live (fails closed; remove `lock` by hand after confirming). Locks from
// another host are never taken over. The directory must be on a local filesystem.

import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { join, resolve } from "node:path";

export type JournalErrorCode =
  | "invalid_run_id"
  | "invalid_fingerprint"
  | "invalid_snapshot"
  | "locked"
  | "lock_lost"
  | "corrupt"
  | "fingerprint_mismatch"
  | "closed";

export class JournalError extends Error {
  readonly code: JournalErrorCode;

  constructor(code: JournalErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "JournalError";
    this.code = code;
  }
}

export interface Journal {
  /** Latest committed snapshot, or undefined if none was ever committed. */
  read(): unknown | undefined;
  /** Atomically and durably replace the snapshot. Must be JSON-serializable. */
  commit(snapshot: unknown): void;
  /** Release the lock. Idempotent. */
  close(): void;
}

const FORMAT = 1;
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const JOURNAL_FILE = "journal.json";
const LOCK_FILE = "lock";

interface LockInfo {
  pid: number;
  host: string;
  token: string;
}

interface Envelope {
  format: number;
  runId: string;
  fingerprint: string;
  seq: number;
  sha256: string;
  payload: unknown;
}

function checksum(runId: string, fingerprint: string, seq: number, payloadJson: string): string {
  return createHash("sha256")
    .update(`${FORMAT}\n${runId}\n${fingerprint}\n${seq}\n${payloadJson}`)
    .digest("hex");
}

function errno(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

function fsyncDir(dir: string): void {
  let fd: number | undefined;
  try {
    fd = openSync(dir, "r");
    fsyncSync(fd);
  } catch (error) {
    // Some platforms cannot fsync directories; the rename is still atomic.
    if (!["EINVAL", "EPERM", "EISDIR", "EACCES", "ENOTSUP"].includes(errno(error) ?? "")) {
      throw error;
    }
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return errno(error) !== "ESRCH";
  }
}

function parseLock(raw: string): LockInfo | undefined {
  try {
    const v = JSON.parse(raw) as Partial<LockInfo> | null;
    if (
      v !== null &&
      typeof v === "object" &&
      Number.isInteger(v.pid) &&
      (v.pid as number) > 0 &&
      typeof v.host === "string" &&
      typeof v.token === "string"
    ) {
      return v as LockInfo;
    }
  } catch {
    // fall through
  }
  return undefined;
}

function readIfExists(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (errno(error) === "ENOENT") return undefined;
    throw error;
  }
}

function unlinkQuiet(path: string): void {
  try {
    unlinkSync(path);
  } catch (error) {
    if (errno(error) !== "ENOENT") throw error;
  }
}

/** Create the lock atomically: write a private temp file, then link it into place. */
function tryCreateLock(dir: string, lockPath: string, info: LockInfo): boolean {
  const tmp = join(dir, `lock.${info.token}.tmp`);
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(info));
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    linkSync(tmp, lockPath);
    return true;
  } catch (error) {
    if (errno(error) === "EEXIST") return false;
    throw error;
  } finally {
    unlinkQuiet(tmp);
  }
}

function acquireLock(dir: string, runId: string, info: LockInfo): string {
  const lockPath = join(dir, LOCK_FILE);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (tryCreateLock(dir, lockPath, info)) return lockPath;

    const raw = readIfExists(lockPath);
    if (raw === undefined) continue; // released meanwhile
    const owner = parseLock(raw);
    if (owner === undefined) {
      throw new JournalError(
        "locked",
        `Run ${runId}: lock file is unreadable; refusing to take over`,
      );
    }
    if (owner.host !== info.host || pidAlive(owner.pid)) {
      throw new JournalError(
        "locked",
        `Run ${runId} is locked by pid ${owner.pid} on ${owner.host}`,
      );
    }

    // Owner is gone. Move the stale lock aside, then confirm we moved the lock we
    // inspected; if someone re-took it in between, put it back and refuse.
    const aside = join(dir, `lock.stale.${info.token}`);
    try {
      renameSync(lockPath, aside);
    } catch (error) {
      if (errno(error) === "ENOENT") continue;
      throw error;
    }
    if (readIfExists(aside) !== raw) {
      try {
        linkSync(aside, lockPath);
      } catch {
        // someone else already holds a fresh lock; nothing to restore
      }
      unlinkQuiet(aside);
      throw new JournalError("locked", `Run ${runId}: lock changed during takeover; try again`);
    }
    unlinkQuiet(aside);
  }
  throw new JournalError("locked", `Run ${runId}: could not acquire lock`);
}

function parseEnvelope(raw: string, runId: string, fingerprint: string): Envelope {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    throw new JournalError("corrupt", `Run ${runId}: journal is not valid JSON`, { cause: error });
  }
  const e = value as Partial<Envelope> | null;
  if (
    e === null ||
    typeof e !== "object" ||
    e.format !== FORMAT ||
    typeof e.runId !== "string" ||
    typeof e.fingerprint !== "string" ||
    !Number.isSafeInteger(e.seq) ||
    (e.seq as number) < 1 ||
    typeof e.sha256 !== "string" ||
    !("payload" in e)
  ) {
    throw new JournalError("corrupt", `Run ${runId}: journal envelope is malformed`);
  }
  const payloadJson = JSON.stringify(e.payload);
  if (
    payloadJson === undefined ||
    checksum(e.runId, e.fingerprint, e.seq as number, payloadJson) !== e.sha256
  ) {
    throw new JournalError("corrupt", `Run ${runId}: journal checksum mismatch`);
  }
  if (e.runId !== runId) {
    throw new JournalError("corrupt", `Run ${runId}: journal belongs to run ${e.runId}`);
  }
  if (e.fingerprint !== fingerprint) {
    throw new JournalError(
      "fingerprint_mismatch",
      `Run ${runId}: saved state was written for a different fingerprint`,
    );
  }
  return e as Envelope;
}

export function openJournal(stateDir: string, runId: string, fingerprint: string): Journal {
  if (
    typeof runId !== "string" ||
    !RUN_ID.test(runId) ||
    runId.endsWith(".") ||
    /^\.+$/.test(runId)
  ) {
    throw new JournalError("invalid_run_id", "Run ID must match [A-Za-z0-9][A-Za-z0-9._-]{0,127}");
  }
  if (typeof fingerprint !== "string" || fingerprint.length === 0) {
    throw new JournalError("invalid_fingerprint", "Fingerprint must be a non-empty string");
  }

  const dir = join(resolve(stateDir), runId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  const token = randomBytes(12).toString("hex");
  const info: LockInfo = { pid: process.pid, host: hostname(), token };
  const lockPath = acquireLock(dir, runId, info);
  const journalPath = join(dir, JOURNAL_FILE);

  let open = true;
  let seq = 0;

  const release = (): void => {
    if (!open) return;
    open = false;
    const owner = parseLock(readIfExists(lockPath) ?? "");
    if (owner?.token === token) unlinkQuiet(lockPath);
  };

  const requireLock = (): void => {
    if (!open) throw new JournalError("closed", `Run ${runId}: journal is closed`);
    if (parseLock(readIfExists(lockPath) ?? "")?.token !== token) {
      open = false;
      throw new JournalError("lock_lost", `Run ${runId}: lock is no longer held`);
    }
  };

  const load = (): Envelope | undefined => {
    const raw = readIfExists(journalPath);
    return raw === undefined ? undefined : parseEnvelope(raw, runId, fingerprint);
  };

  try {
    // Validate existing state before anyone relies on it, and clear temp files
    // left by a writer that died between write and rename.
    seq = load()?.seq ?? 0;
    for (const name of readdirSync(dir)) {
      if (
        /^(journal\.json|lock)\.[0-9a-f]+\.tmp$/.test(name) ||
        /^lock\.stale\.[0-9a-f]+$/.test(name)
      ) {
        unlinkQuiet(join(dir, name));
      }
    }
  } catch (error) {
    release();
    throw error;
  }

  return {
    read(): unknown | undefined {
      requireLock();
      const env = load();
      if (env === undefined) return undefined;
      if (env.seq !== seq) {
        throw new JournalError(
          "corrupt",
          `Run ${runId}: journal changed underneath the lock holder`,
        );
      }
      return JSON.parse(JSON.stringify(env.payload)) as unknown;
    },

    commit(snapshot: unknown): void {
      requireLock();
      let payloadJson: string | undefined;
      try {
        payloadJson = JSON.stringify(snapshot);
      } catch (error) {
        throw new JournalError("invalid_snapshot", "Snapshot is not JSON-serializable", {
          cause: error,
        });
      }
      if (payloadJson === undefined) {
        throw new JournalError("invalid_snapshot", "Snapshot is not JSON-serializable");
      }
      const next = seq + 1;
      const text = JSON.stringify({
        format: FORMAT,
        runId,
        fingerprint,
        seq: next,
        sha256: checksum(runId, fingerprint, next, payloadJson),
        payload: JSON.parse(payloadJson) as unknown,
      });

      const tmp = join(dir, `${JOURNAL_FILE}.${randomBytes(8).toString("hex")}.tmp`);
      const fd = openSync(tmp, "wx", 0o600);
      try {
        try {
          writeFileSync(fd, text);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        renameSync(tmp, journalPath);
      } catch (error) {
        unlinkQuiet(tmp);
        throw error;
      }
      seq = next;
      fsyncDir(dir);
    },

    close(): void {
      release();
    },
  };
}
