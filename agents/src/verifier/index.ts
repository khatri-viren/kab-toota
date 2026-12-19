/**
 * Verifier (PLAN.md §11-13). Fail closed: anything not positively proven is never certified.
 *
 * `verifyPatch` rechecks the Fixer's proposal against the known-bad base, rechecks the hashes and
 * shape of the two private unified diffs, then drives injected trusted callbacks in a fixed order:
 * baseline suite at bad, test alone (expected red), same frozen test with the fix (green), the
 * independent repro, the full suite, and only then the target-analysis gate. This module never
 * spawns a process, touches the network, journals, or runs target code; the lead wraps the callbacks
 * with durable checkpoints. Results carry fixed text and allowlisted references only, never diffs,
 * test names or tool output.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  id,
  InvestigationResult,
  PatchProposal,
  type VerificationResult,
} from "../../../contracts/index.js";

export type Check = "pass" | "fail" | "not_run";
export type ProposedPatch = Extract<PatchProposal, { status: "proposed" }>;
/** The contract result plus the baseline suite check recorded at the known-bad base. */
export type VerifierResult = VerificationResult & { baseline: Check };

export type StepName = "baseline" | "red" | "green" | "repro" | "suite";

export interface StepRequest {
  step: StepName;
  /** `test` runs only the approved test file; `suite` and `repro` use the case manifest. */
  operation: "suite" | "test" | "repro";
  /** Known-bad commit to check out in a fresh sandbox. */
  base: string;
  testPath: string;
  /** Private diffs to apply in order: none, the test alone, or the test then the implementation. */
  diffs: readonly string[];
  /** SHA-256 of each entry in `diffs`; the executor must echo them back. */
  diffSha256: readonly string[];
}

export interface StepOutcome {
  status: "passed" | "failed" | "timeout" | "cancelled" | "error";
  /** Required for a failed `red` step: `expected` is the bug's signature, `setup` any other error. */
  kind?: "expected" | "setup" | "other";
  /** Opaque ids of failing tests. Required (nonempty) for a failed `baseline` or `suite` step. */
  failureIds?: string[];
  /** Hashes of the diffs actually applied, in order. Required for passed and failed. */
  diffSha256?: string[];
  /** Allowlisted ids. At least one is required for passed and failed. */
  evidenceRefs: string[];
}

export interface CallContext {
  signal: AbortSignal;
  deadlineMs: number;
}

export interface GateRequest {
  project: string;
  base: string;
  patchDigest: string;
}

export type GateOutcome =
  | {
      status: "pass" | "fail";
      project: string;
      analysisId: string;
      base: string;
      candidate: string;
      patchDigest: string;
      evidenceRefs?: string[];
    }
  | { status: "timeout" | "stale" | "missing" | "error" };

export interface VerifierCallbacks {
  /** Trusted isolated executor: one fresh sandbox per call. Never a real shell here. */
  execute: (request: StepRequest, context: CallContext) => Promise<StepOutcome>;
  /** Trusted target-analysis lookup. Called only after every other check passed. */
  gate: (request: GateRequest, context: CallContext) => Promise<GateOutcome>;
}

export interface VerifyInput {
  proposal: PatchProposal;
  investigation: InvestigationResult;
  /** Fixer artifacts: ref to unified diff text. */
  artifacts: Readonly<Record<string, string>>;
  /** The only two paths the Fixer may touch (repo-relative). */
  approved: { source: string; test: string };
  /** Trusted analysis project for this case. */
  project: string;
  /** Required. Anything other than `false` can never certify. */
  synthetic: boolean;
  /**
   * Candidate SHA from the trusted submission receipt. Required to certify: the gate must echo
   * exactly this SHA, and a missing or null value can never reach `ready_for_review`.
   */
  expectedCandidate?: string | null;
  /** Absolute epoch deadline in milliseconds. */
  deadlineMs: number;
  signal?: AbortSignal;
}

export class VerifierError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VerifierError";
  }
}

/** Fixed, safe text for the Fixer's one retry; never derived from target output. */
export const FEEDBACK = {
  redPassed:
    "The new test passed on the known-bad base. Make the regression test fail there for the reported bug.",
  redBroken:
    "The new test failed for a reason other than the reported bug. Make it run cleanly and fail only for the reported bug.",
  green:
    "The new test still failed with the fix applied. Make the fix satisfy the same regression test.",
  repro:
    "The independent reproduction still failed with the fix applied. Fix the reported behavior.",
  suite:
    "The fix introduced new failures in the existing test suite. Preserve existing behavior while fixing the bug.",
  gate: "The quality analysis reported new findings on the change. Address them without changing behavior.",
} as const;

const MAX_DIFF_BYTES = 128 * 1024;
const MAX_DIFF_ROWS = 6000;
const MAX_REFS = 64;
const DIR = /^[A-Za-z0-9_-]+$/;
const FILE = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:js|ts)$/;
const HUNK = /^@@ -(0|[1-9]\d{0,6}),(\d{1,5}) \+(0|[1-9]\d{0,6}),(\d{1,5}) @@$/;
const SHA = /^[a-f0-9]{40}$/;
const DIGEST = /^[a-f0-9]{64}$/;

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/** Identity the target-analysis gate must echo: SHA-256 of JSON `[base, test hash, implementation hash]`. */
export function patchDigest(
  patch: Pick<ProposedPatch, "base" | "test" | "implementation">,
): string {
  return sha256(JSON.stringify([patch.base, patch.test.sha256, patch.implementation.sha256]));
}

/** Strict shape of a trusted executor's answer; exported for the journal wrapper. */
export const outcomeSchema = z.strictObject({
  status: z.enum(["passed", "failed", "timeout", "cancelled", "error"]),
  kind: z.enum(["expected", "setup", "other"]).optional(),
  failureIds: z.array(id).max(500).optional(),
  diffSha256: z.array(z.string().regex(DIGEST)).max(2).optional(),
  evidenceRefs: z.array(id).max(32),
});

const gateSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.enum(["pass", "fail"]),
    project: z.string().min(1).max(512),
    analysisId: id,
    base: z.string().regex(SHA),
    candidate: z.string().regex(SHA),
    patchDigest: z.string().regex(DIGEST),
    evidenceRefs: z.array(id).max(8).optional(),
  }),
  z.strictObject({ status: z.enum(["timeout", "stale", "missing", "error"]) }),
]);

const wellFormed = (value: string) => Buffer.from(value, "utf8").toString("utf8") === value;

/** Control (other than LF and tab), bidi-override, line-separator and BOM characters. */
function unsafeChars(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
    if (control && char !== "\n" && char !== "\t") return true;
    if ([0x2028, 0x2029, 0xfeff].includes(code)) return true;
    if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) return true;
  }
  return false;
}

/** Same path rules as the Fixer: `dir/` plus at most two plain subdirectories and a .js/.ts file. */
function approvedPath(path: unknown, dir: "src" | "tests"): path is string {
  if (typeof path !== "string" || path.length > 120 || !path.startsWith(`${dir}/`)) return false;
  const segments = path.split("/");
  const name = segments.pop() as string;
  return (
    FILE.test(name) &&
    segments.length <= 3 &&
    segments.slice(1).every((s) => DIR.test(s) && s !== "node_modules")
  );
}

/**
 * Accepts only the Fixer's own format for exactly one file: the three header lines for `path`,
 * then counted hunks. Extra files, modes, renames, binary, no-newline markers and trailing text fail.
 */
function validDiff(diff: unknown, path: string): boolean {
  if (typeof diff !== "string" || diff.length === 0) return false;
  if (Buffer.byteLength(diff, "utf8") > MAX_DIFF_BYTES || !wellFormed(diff)) return false;
  if (unsafeChars(diff) || diff.includes("\r") || !diff.endsWith("\n")) return false;
  const rows = diff.slice(0, -1).split("\n");
  if (rows.length > MAX_DIFF_ROWS) return false;
  if (rows[0] !== `diff --git a/${path} b/${path}`) return false;
  if (rows[1] !== `--- a/${path}` || rows[2] !== `+++ b/${path}`) return false;
  let at = 3;
  let hunks = 0;
  let changed = false;
  let nextOld = 0;
  while (at < rows.length) {
    const match = HUNK.exec(rows[at++]);
    if (!match) return false;
    const [oldStart, oldCount, , newCount] = match.slice(1).map(Number);
    if (oldCount + newCount === 0 || oldStart < nextOld) return false;
    nextOld = oldStart + oldCount;
    let seenOld = 0;
    let seenNew = 0;
    while (seenOld < oldCount || seenNew < newCount) {
      const kind = rows[at++]?.[0];
      if (kind === " ") {
        seenOld++;
        seenNew++;
      } else if (kind === "-") {
        seenOld++;
        changed = true;
      } else if (kind === "+") {
        seenNew++;
        changed = true;
      } else return false;
      if (seenOld > oldCount || seenNew > newCount) return false;
    }
    hunks++;
  }
  return hunks > 0 && changed;
}

interface Prepared {
  proposal: ProposedPatch;
  test: string;
  implementation: string;
}

/** Everything checked before any callback runs; undefined means reject. */
function prepare(input: VerifyInput, proposal: ProposedPatch): Prepared | undefined {
  const inv = InvestigationResult.safeParse(input.investigation);
  if (!inv.success) return undefined;
  const { data } = inv;
  if (data.verdict !== "identified" || data.good === data.bad) return undefined;
  if (data.runId !== proposal.runId || data.caseId !== proposal.caseId) return undefined;
  if (data.bad !== proposal.base) return undefined;
  const { project, approved, artifacts } = input;
  if (typeof project !== "string" || project.trim() !== project) return undefined;
  if (project.length === 0 || project.length > 512) return undefined;
  if (!approved || !approvedPath(approved.source, "src") || !approvedPath(approved.test, "tests")) {
    return undefined;
  }
  if (!artifacts || typeof artifacts !== "object") return undefined;
  if (!Number.isFinite(input.deadlineMs)) return undefined;
  if (input.expectedCandidate != null && !SHA.test(input.expectedCandidate)) return undefined;
  const fetch = (kind: "test" | "implementation", path: string) => {
    const artifact = proposal[kind];
    const prefix = kind === "test" ? "test" : "impl";
    if (artifact.ref !== `${prefix}-a${proposal.attempt}-${artifact.sha256.slice(0, 16)}`) return;
    if (!Object.hasOwn(artifacts, artifact.ref)) return;
    const diff = artifacts[artifact.ref];
    if (typeof diff !== "string" || sha256(diff) !== artifact.sha256) return;
    return validDiff(diff, path) ? diff : undefined;
  };
  const test = fetch("test", approved.test);
  const implementation = fetch("implementation", approved.source);
  if (test === undefined || implementation === undefined) return undefined;
  return { proposal, test, implementation };
}

const STOP = Symbol("stop");

/** Run a trusted callback under the deadline and signal. Late, thrown or aborted results are STOP. */
async function guarded<T>(
  call: (context: CallContext) => Promise<T>,
  input: VerifyInput,
): Promise<T | typeof STOP> {
  const remaining = input.deadlineMs - Date.now();
  if (remaining <= 0 || input.signal?.aborted) return STOP;
  const timeout = AbortSignal.timeout(remaining);
  const signal = input.signal ? AbortSignal.any([timeout, input.signal]) : timeout;
  let onAbort: () => void = () => undefined;
  const aborted = new Promise<typeof STOP>((resolve) => {
    onAbort = () => resolve(STOP);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const result = await Promise.race([
      (async () => call({ signal, deadlineMs: input.deadlineMs }))(),
      aborted,
    ]);
    // A result that arrives at or after the deadline, or after cancellation, is never trusted.
    return signal.aborted || Date.now() >= input.deadlineMs ? STOP : result;
  } catch {
    return STOP;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

interface Step {
  state: "pass" | "fail" | "stop";
  kind?: "expected" | "setup" | "other";
  ids: string[];
  refs: string[];
}
const stopped: Step = { state: "stop", ids: [], refs: [] };

function classify(step: StepName, expected: readonly string[], raw: unknown): Step {
  const parsed = outcomeSchema.safeParse(raw);
  if (!parsed.success) return stopped;
  const o = parsed.data;
  if (o.status !== "passed" && o.status !== "failed") return { ...stopped, refs: o.evidenceRefs };
  const ids = o.failureIds ?? [];
  const sameDiffs = JSON.stringify(o.diffSha256) === JSON.stringify(expected);
  if (o.evidenceRefs.length === 0 || !sameDiffs || new Set(ids).size !== ids.length) return stopped;
  const base = { ids, refs: o.evidenceRefs };
  if (o.status === "passed") {
    return o.kind === undefined && ids.length === 0 ? { ...base, state: "pass" } : stopped;
  }
  if (o.kind === "setup") return stopped;
  const counted = step === "baseline" || step === "suite";
  if (counted && ids.length === 0) return stopped;
  if (step === "red" && o.kind === undefined) return stopped;
  return { ...base, state: "fail", kind: o.kind };
}

/**
 * Verify one proposal. Resolves with a contract-shaped result and never throws for patch, executor,
 * gate, timeout or cancellation problems (those are `unverified`, or `needs_work` for completed
 * failures). Throws VerifierError only for a malformed proposal or callbacks, which are
 * integration bugs. `ready_for_review` requires every check, a matching passing gate and
 * `synthetic === false`.
 */
export async function verifyPatch(
  input: VerifyInput,
  callbacks: VerifierCallbacks,
): Promise<VerifierResult> {
  const parsed = PatchProposal.safeParse(input?.proposal);
  if (!parsed.success) throw new VerifierError("invalid verifier input: proposal");
  if (typeof callbacks?.execute !== "function" || typeof callbacks.gate !== "function") {
    throw new VerifierError("invalid verifier input: callbacks");
  }
  const proposal = parsed.data;
  const result: VerifierResult = {
    schemaVersion: 1,
    runId: proposal.runId,
    caseId: proposal.caseId,
    attempt: proposal.attempt,
    decision: "unverified",
    baseline: "not_run",
    before: "not_run",
    after: "not_run",
    repro: "not_run",
    suite: "not_run",
    scan: null,
    feedback: null,
    evidenceRefs: [],
  };
  if (proposal.status !== "proposed") return { ...result, decision: "not_attempted" };
  const prepared = prepare(input, proposal);
  if (!prepared) return result;

  const refs = new Set([proposal.test.ref, proposal.implementation.ref]);
  const finish = (decision: VerifierResult["decision"], feedback: string | null = null) => {
    result.decision = decision;
    result.feedback = feedback;
    result.evidenceRefs = [...refs].slice(0, MAX_REFS);
    return result;
  };
  const run = async (step: StepName, operation: StepRequest["operation"], diffs: string[]) => {
    // Expected hashes live here; the callback gets fresh copies so mutation cannot alter them.
    const expected = diffs.map(sha256);
    const raw = await guarded(
      (context) =>
        callbacks.execute(
          {
            step,
            operation,
            base: proposal.base,
            testPath: input.approved.test,
            diffs: [...diffs],
            diffSha256: [...expected],
          },
          context,
        ),
      input,
    );
    const outcome = raw === STOP ? stopped : classify(step, expected, raw);
    for (const ref of outcome.refs) refs.add(ref);
    return outcome;
  };
  const needsWork = (feedback: string) => finish("needs_work", feedback);
  const { test, implementation } = prepared;
  const mark = (step: Step): Check => (step.state === "stop" ? "not_run" : step.state);

  const baseline = await run("baseline", "suite", []);
  result.baseline = mark(baseline);
  if (baseline.state === "stop") return finish("unverified");

  const red = await run("red", "test", [test]);
  if (red.state === "stop") return finish("unverified");
  if (red.state === "pass") {
    result.before = "pass";
    return needsWork(FEEDBACK.redPassed);
  }
  if (red.kind !== "expected") return needsWork(FEEDBACK.redBroken);
  result.before = "fail";

  const green = await run("green", "test", [test, implementation]);
  result.after = mark(green);
  if (green.state === "stop") return finish("unverified");
  if (green.state === "fail") return needsWork(FEEDBACK.green);

  const repro = await run("repro", "repro", [test, implementation]);
  result.repro = mark(repro);
  if (repro.state === "stop") return finish("unverified");
  if (repro.state === "fail") return needsWork(FEEDBACK.repro);

  const suite = await run("suite", "suite", [test, implementation]);
  result.suite = mark(suite);
  if (suite.state === "stop") return finish("unverified");
  if (suite.state === "fail") {
    const known = new Set(baseline.ids);
    // Only failures absent at the known-bad base are the patch's fault; others are reported apart.
    return suite.ids.some((name) => !known.has(name))
      ? needsWork(FEEDBACK.suite)
      : finish("unverified");
  }

  // Without a trusted expected candidate nothing can be matched, so the gate is not even asked.
  if (input.synthetic !== false || !input.expectedCandidate) return finish("unverified");
  const digest = patchDigest(proposal);
  const request: GateRequest = { project: input.project, base: proposal.base, patchDigest: digest };
  const raw = await guarded((context) => callbacks.gate({ ...request }, context), input);
  // `request` holds only strings, so the shallow copy above cannot be mutated through.
  const gate = raw === STOP ? undefined : gateSchema.safeParse(raw);
  if (!gate?.success) return finish("unverified");
  const g = gate.data;
  if (g.status !== "pass" && g.status !== "fail") return finish("unverified");
  const matches =
    g.project === input.project &&
    g.base === proposal.base &&
    g.patchDigest === digest &&
    g.candidate !== proposal.base &&
    g.candidate === input.expectedCandidate;
  if (!matches) return finish("unverified");
  for (const ref of g.evidenceRefs ?? []) refs.add(ref);
  result.scan = {
    project: g.project,
    analysisId: g.analysisId,
    base: g.base,
    candidate: g.candidate,
    patchDigest: g.patchDigest,
    gate: g.status,
  };
  return g.status === "pass" ? finish("ready_for_review") : needsWork(FEEDBACK.gate);
}
