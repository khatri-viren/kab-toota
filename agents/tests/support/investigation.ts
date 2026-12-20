// In-memory stand-ins. No target command runs: outcomes are scripted per commit.
import { createHash } from "node:crypto";
import type { JobContext, RegressionCase } from "../../../contracts/index.js";
import {
  type EvidenceStore,
  type ExecutionEvidence,
  type Executor,
  SandboxError,
} from "../../src/execution/types.js";
import type { BisectStep, Decision, History } from "../../src/git/types.js";
import { Ledger, type LedgerOptions } from "../../src/investigator/ledger.js";

export const SIGNATURE = "expected 2, received 0";
export const ENVIRONMENT = "e".repeat(64);
export const sha = (n: number) => n.toString(16).padStart(40, "0");

export type Outcome =
  "pass" | "fail" | "unrelated" | "build" | "timeout" | "missing-command" | "setup" | "cancel";

/** `script` gets the commit and how many times it has been tested before (0 on the first run). */
export class FakeExecutor implements Executor {
  readonly repros: string[] = [];
  readonly discarded: string[] = [];
  executions = 0;
  failNext: SandboxError[] = [];
  readonly #stored = new Map<string, ExecutionEvidence>();
  readonly #built = new Set<string>();
  readonly #tested = new Map<string, number>();

  constructor(readonly script: (commit: string, previous: number) => Outcome) {}

  readonly evidence: EvidenceStore = {
    put: async (value) => {
      const ref = createHash("sha256").update(JSON.stringify(value)).digest("hex");
      this.#stored.set(ref, value);
      return ref;
    },
    get: async (ref) => {
      const value = this.#stored.get(ref);
      if (!value) throw new Error("missing evidence");
      return value;
    },
  };

  execute: Executor["execute"] = async ({ manifest, operation, commit }) => {
    this.executions++;
    const error = this.failNext.shift();
    if (error) throw error;
    const previous = this.#tested.get(commit) ?? 0;
    const outcome = this.script(commit, previous);
    if (outcome === "setup") throw new SandboxError("setup_failed", "too large");
    const failed = operation === "build" && outcome === "build";
    if (operation === "repro") {
      if (!this.#built.has(commit)) throw new SandboxError("build_required", "not built");
      this.repros.push(commit);
    }
    if (operation === "repro" || failed) this.#tested.set(commit, previous + 1);
    if (operation === "build" && !failed) this.#built.add(commit);

    const ended = operation === "repro" ? outcome : failed ? "build" : "pass";
    const exitCode = {
      pass: 0,
      fail: 1,
      unrelated: 1,
      build: 2,
      timeout: null,
      "missing-command": 127,
      cancel: null,
    }[ended];
    const result = {
      exitCode,
      signal: null,
      timedOut: ended === "timeout",
      cancelled: ended === "cancel",
      durationMs: 5,
    };
    const ref = await this.evidence.put({
      schemaVersion: 1,
      caseId: manifest.caseId,
      commit,
      operation,
      command: manifest[operation],
      environment: ENVIRONMENT,
      ...result,
      output: ended === "fail" || ended === "timeout" ? `Error: ${SIGNATURE}` : "other output",
      outputTruncated: false,
    });
    return { ...result, evidenceRefs: [ref] };
  };

  environment = async () => ENVIRONMENT;
  discard = async (_manifest: RegressionCase, commit: string) => {
    this.#built.delete(commit);
    this.discarded.push(commit);
  };
}

export function manifestFor(commits: readonly string[]): RegressionCase {
  return {
    schemaVersion: 1,
    caseId: "fake-case",
    repository: "fixture:fake",
    good: commits[0],
    bad: commits[commits.length - 1],
    runtime: "node@24.8.0",
    build: ["true"],
    repro: ["node", "/case/repro.mjs"],
    suite: ["true"],
    failureSignature: SIGNATURE,
    timeoutMs: 1000,
  };
}

export function contextFor(overrides: Partial<JobContext> = {}): JobContext {
  return {
    runId: "unit",
    caseId: "fake-case",
    deadlineMs: Date.now() + 60_000,
    signal: new AbortController().signal,
    progress: () => {},
    ...overrides,
  };
}

/** Behaves like the journal across restarts: snapshots are copied, never shared. */
export class MemoryJournal {
  saved: string | undefined;
  commits = 0;
  /** Simulates a crash right after this many commits. */
  crashAfter = Number.POSITIVE_INFINITY;
  read = () => (this.saved === undefined ? undefined : JSON.parse(this.saved));
  commit = (snapshot: unknown) => {
    this.saved = JSON.stringify(snapshot);
    if (++this.commits === this.crashAfter) throw new Error("crash");
  };
}

export function ledgerFor(
  executor: Executor,
  manifest: RegressionCase,
  journal = new MemoryJournal(),
  context = contextFor(),
  extra: Partial<LedgerOptions> = {},
): Ledger {
  return new Ledger({
    manifest,
    executor,
    environment: ENVIRONMENT,
    context,
    journal,
    ...extra,
  });
}

/** Plain binary search over a line of commits, with the nearest untested commit after a skip. */
export function memoryHistory(commits: readonly string[]): History {
  return {
    dir: "/unused",
    good: commits[0],
    bad: commits[commits.length - 1],
    commits,
    archive: async () => {},
    readFile: async () => {
      throw new Error("memoryHistory has no files");
    },
    bisect: async (savedLog) => {
      const decisions: Decision[] = savedLog ? JSON.parse(savedLog) : [];
      const at = (commit: string) => commits.indexOf(commit);
      const of = (result: string) =>
        decisions.filter((d) => d.result === result).map((d) => at(d.commit));
      const candidates = async () =>
        commits.slice(
          Math.max(0, ...of("good")) + 1,
          Math.min(commits.length - 1, ...of("bad")) + 1,
        );
      return {
        candidates,
        next: async (): Promise<BisectStep> => {
          const left = await candidates();
          if (left.length === 1) return { state: "found", culprit: left[0] };
          const open = left.slice(0, -1).filter((c) => !of("skip").includes(at(c)));
          if (open.length === 0) return { state: "ambiguous", candidates: left };
          return { state: "probe", commit: open[Math.floor((open.length - 1) / 2)] };
        },
        mark: async (commit, result) => {
          decisions.push({ commit, result });
        },
        decisions: async () => [...decisions],
        log: async () => JSON.stringify(decisions),
      };
    },
  };
}
