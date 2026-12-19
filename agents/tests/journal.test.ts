import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JournalError, openJournal } from "../src/runtime/journal.js";

const FP = "fingerprint-a";
const journalSource = join(dirname(fileURLToPath(import.meta.url)), "../src/runtime/journal.ts");

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "journal-test-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const stateDir = (): string => join(root, "state");
const runDir = (id: string): string => join(stateDir(), id);
const journalFile = (id: string): string => join(runDir(id), "journal.json");

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(JournalError);
    return (error as JournalError).code;
  }
  return undefined;
}

describe("snapshots", () => {
  it("reads undefined before the first commit, then returns the latest commit after reopen", () => {
    const a = openJournal(stateDir(), "run-1", FP);
    expect(a.read()).toBeUndefined();
    a.commit({ step: 1, nested: { list: [1, "two", null] } });
    a.commit({ step: 2 });
    expect(a.read()).toEqual({ step: 2 });
    a.close();

    const b = openJournal(stateDir(), "run-1", FP);
    expect(b.read()).toEqual({ step: 2 });
    b.commit(null);
    b.close();
    const c = openJournal(stateDir(), "run-1", FP);
    expect(c.read()).toBeNull();
    c.close();
  });

  it("leaves no temp files behind and keeps runs independent", () => {
    const a = openJournal(stateDir(), "a", FP);
    const b = openJournal(stateDir(), "b", FP);
    a.commit("A");
    b.commit("B");
    expect(a.read()).toBe("A");
    expect(b.read()).toBe("B");
    expect(readdirSync(runDir("a")).sort()).toEqual(["journal.json", "lock"]);
    a.close();
    b.close();
    expect(readdirSync(runDir("a"))).toEqual(["journal.json"]);
  });

  it("rejects snapshots that cannot be serialized and keeps the previous one", () => {
    const j = openJournal(stateDir(), "r", FP);
    j.commit({ ok: true });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(codeOf(() => j.commit(undefined))).toBe("invalid_snapshot");
    expect(codeOf(() => j.commit(cyclic))).toBe("invalid_snapshot");
    expect(codeOf(() => j.commit(1n))).toBe("invalid_snapshot");
    expect(j.read()).toEqual({ ok: true });
    j.close();
  });
});

describe("run IDs", () => {
  it.each([
    "",
    ".",
    "..",
    "../x",
    "a/b",
    "a\\b",
    "/abs",
    "-lead",
    ".hidden",
    "trail.",
    "a b",
    "a\0b",
    "x".repeat(129),
  ])("rejects %j", (id) => {
    expect(codeOf(() => openJournal(stateDir(), id, FP))).toBe("invalid_run_id");
    expect(readdirSync(root)).toEqual([]); // nothing created, nothing escaped
  });

  it.each(["run-1", "2026-12-22T01", "A_b.c-9", "x".repeat(128)])("accepts %j", (id) => {
    const j = openJournal(stateDir(), id, FP);
    j.commit(1);
    j.close();
  });

  it("rejects an empty fingerprint", () => {
    expect(codeOf(() => openJournal(stateDir(), "r", ""))).toBe("invalid_fingerprint");
  });
});

describe("fail closed", () => {
  function seed(id = "r"): void {
    const j = openJournal(stateDir(), id, FP);
    j.commit({ verdict: "culprit abc123" });
    j.close();
  }

  it("refuses a different fingerprint, keeps the file and releases the lock", () => {
    seed();
    const before = readFileSync(journalFile("r"), "utf8");
    expect(codeOf(() => openJournal(stateDir(), "r", "other"))).toBe("fingerprint_mismatch");
    expect(readFileSync(journalFile("r"), "utf8")).toBe(before);
    const j = openJournal(stateDir(), "r", FP);
    expect(j.read()).toEqual({ verdict: "culprit abc123" });
    j.close();
  });

  const tampers: Record<string, (text: string) => string> = {
    truncated: (t) => t.slice(0, Math.floor(t.length / 2)),
    empty: () => "",
    "not json": () => "garbage",
    "changed payload": (t) => t.replace("abc123", "def456"),
    "wrong shape": () => '{"format":1}',
    "unknown format": (t) => t.replace('"format":1', '"format":2'),
  };

  it.each(Object.keys(tampers))("refuses a %s journal", (name) => {
    seed();
    const text = readFileSync(journalFile("r"), "utf8");
    const bad = (tampers[name] as (t: string) => string)(text);
    writeFileSync(journalFile("r"), bad);
    expect(codeOf(() => openJournal(stateDir(), "r", FP))).toBe("corrupt");
    expect(readFileSync(journalFile("r"), "utf8")).toBe(bad); // not overwritten
    expect(readdirSync(runDir("r"))).toEqual(["journal.json"]); // lock released
  });

  it("refuses a journal copied from another run", () => {
    seed("r");
    mkdirSync(runDir("s"), { recursive: true });
    copyFileSync(journalFile("r"), journalFile("s"));
    expect(codeOf(() => openJournal(stateDir(), "s", FP))).toBe("corrupt");
  });

  it("detects tampering after open", () => {
    const j = openJournal(stateDir(), "r", FP);
    j.commit({ a: 1 });
    writeFileSync(journalFile("r"), "{}");
    expect(codeOf(() => j.read())).toBe("corrupt");
    j.close();
  });
});

describe("locking", () => {
  it("prevents a second writer until the first closes", () => {
    const a = openJournal(stateDir(), "r", FP);
    expect(codeOf(() => openJournal(stateDir(), "r", FP))).toBe("locked");
    a.commit(1);
    a.close();
    a.close(); // idempotent
    const b = openJournal(stateDir(), "r", FP);
    expect(b.read()).toBe(1);
    b.close();
  });

  it("failed opens do not release the holder lock", () => {
    const a = openJournal(stateDir(), "r", FP);
    expect(codeOf(() => openJournal(stateDir(), "r", FP))).toBe("locked");
    expect(codeOf(() => openJournal(stateDir(), "r", FP))).toBe("locked");
    a.commit("still mine");
    a.close();
  });

  it("rejects use after close", () => {
    const j = openJournal(stateDir(), "r", FP);
    j.close();
    expect(codeOf(() => j.read())).toBe("closed");
    expect(codeOf(() => j.commit(1))).toBe("closed");
  });

  it("stops writing if the lock was removed from under it", () => {
    const j = openJournal(stateDir(), "r", FP);
    rmSync(join(runDir("r"), "lock"));
    expect(codeOf(() => j.commit(1))).toBe("lock_lost");
    j.close();
  });

  it("takes over a lock whose owner is dead", () => {
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    mkdirSync(runDir("r"), { recursive: true });
    writeFileSync(
      join(runDir("r"), "lock"),
      JSON.stringify({ pid: dead, host: hostname(), token: "deadbeef" }),
    );
    const j = openJournal(stateDir(), "r", FP);
    j.commit("recovered");
    expect(j.read()).toBe("recovered");
    j.close();
  });

  it("refuses locks it cannot prove stale (live pid, other host, unreadable)", () => {
    mkdirSync(runDir("r"), { recursive: true });
    const lock = join(runDir("r"), "lock");
    for (const content of [
      JSON.stringify({ pid: process.pid, host: hostname(), token: "x" }),
      JSON.stringify({ pid: 999999, host: `${hostname()}-other`, token: "x" }),
      "not json",
    ]) {
      writeFileSync(lock, content);
      expect(codeOf(() => openJournal(stateDir(), "r", FP))).toBe("locked");
      expect(readFileSync(lock, "utf8")).toBe(content);
    }
  });
});

describe("crash recovery with a real process", () => {
  // The child is plain Node loading journal.ts directly (type stripping, Node >=22.18).
  const childScript = `
    const { openJournal } = await import(process.env.JOURNAL_URL);
    const j = openJournal(process.env.STATE_DIR, process.env.RUN_ID, process.env.FP);
    j.commit({ n: 1 });
    j.commit({ n: 2 });
    process.stdout.write('ready\\n');
    setInterval(() => {}, 1000);
  `;

  async function startChild(runId: string, fp: string): Promise<ReturnType<typeof spawn>> {
    const child = spawn(process.execPath, ["--input-type=module", "-e", childScript], {
      env: {
        ...process.env,
        JOURNAL_URL: pathToFileURL(journalSource).href,
        STATE_DIR: stateDir(),
        RUN_ID: runId,
        FP: fp,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr?.on("data", (d: Buffer) => (stderr += d.toString()));
    await new Promise<void>((ok, fail) => {
      child.stdout?.once("data", () => ok());
      child.once("exit", (code) => fail(new Error(`child exited early (${code}): ${stderr}`)));
    });
    return child;
  }

  it("blocks a concurrent resume while the worker lives, then recovers after SIGKILL", async () => {
    const child = await startChild("run-kill", FP);
    try {
      expect(codeOf(() => openJournal(stateDir(), "run-kill", FP))).toBe("locked");

      // Leftover from an interrupted write must neither be read nor block recovery.
      writeFileSync(join(runDir("run-kill"), "journal.json.0123abcd.tmp"), '{"partial":');

      const exited = new Promise<void>((ok) => child.once("exit", () => ok()));
      child.kill("SIGKILL");
      await exited;
    } finally {
      child.kill("SIGKILL");
    }

    const j = openJournal(stateDir(), "run-kill", FP);
    expect(j.read()).toEqual({ n: 2 });
    j.commit({ n: 3 });
    j.close();
    expect(readdirSync(runDir("run-kill"))).toEqual(["journal.json"]);

    const again = openJournal(stateDir(), "run-kill", FP);
    expect(again.read()).toEqual({ n: 3 });
    again.close();
  }, 30_000);

  it("a restarted worker with a different fingerprint is refused after a kill", async () => {
    const child = await startChild("run-fp", FP);
    const exited = new Promise<void>((ok) => child.once("exit", () => ok()));
    child.kill("SIGKILL");
    await exited;
    expect(codeOf(() => openJournal(stateDir(), "run-fp", "changed-config"))).toBe(
      "fingerprint_mismatch",
    );
    const j = openJournal(stateDir(), "run-fp", FP);
    expect(j.read()).toEqual({ n: 2 });
    j.close();
  }, 30_000);
});
