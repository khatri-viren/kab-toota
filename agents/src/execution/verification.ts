// Patch-aware adapter from the Verifier's `StepRequest` to the Docker executor (A2).
//
// The caller supplies a trusted archive writer that returns the pinned base with exactly the
// requested diffs applied. This module never applies diffs, never accepts commands from the model
// and never runs target code on the controller: every command is either a reviewed manifest command
// or the reviewed `testCommand`, and every step builds and runs in fresh, isolated sandboxes.
// Anything not positively proven (bad request, stale inputs, setup problems, unmatched failure)
// becomes a non-result status, which the Verifier never certifies.

import { createHash, randomBytes } from "node:crypto";
import { constants, createWriteStream } from "node:fs";
import { lstat, mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { id, type JobContext, RegressionCase } from "../../../contracts/index.js";
import type { VerificationServices } from "../runtime/verification.js";
import type { StepName, StepOutcome, StepRequest } from "../verifier/index.js";
import {
  createDockerExecutor,
  DEFAULT_LIMITS,
  type DockerExecutor,
  type DockerExecutorOptions,
} from "./executor.js";
import { checkSourceTar, sha256 } from "./files.js";
import { type ExecutionEvidence, SandboxError } from "./types.js";

export type StepExecute = VerificationServices["execute"];

export interface StepExecutorOptions {
  /** Run identity passed to the sandbox for labels, cleanup and temporary files. */
  runId: string;
  /** Private directory shared with the Docker executor (evidence, case snapshots, temporary files). */
  stateDir: string;
  /** Host directory with the reviewed external repro files, mounted read-only at /case. */
  caseFiles: (item: RegressionCase) => string;
  /**
   * Trusted writer: write a tar of the pinned `step.base` with `step.diffs` applied, in order, to
   * `destination`. The adapter hashes the result and binds its digest into the build identity.
   */
  source: (item: RegressionCase, step: StepRequest, destination: string) => Promise<void>;
  /**
   * Reviewed command for the new regression test, run for `red` and `green`. It must contain the
   * approved test path as an argument; `{test}` is replaced by that path. It must differ from the
   * case's repro and suite commands.
   */
  testCommand: string[];
  /** Text a failing `red` run must print to count as the reported bug (`kind: "expected"`). */
  failureSignature: string;
  /**
   * Optional reviewed parser: opaque ids of the failing tests in a failed `baseline` or `suite`
   * output. Without it, or when it finds nothing, a failure gets one coarse id, so a suite failure
   * can never be attributed to the patch when the baseline already failed.
   */
  failureIds?: (output: string) => string[];
  /** Docker client, approved images and limits, as for `createDockerExecutor`. */
  docker?: DockerExecutorOptions["docker"];
  images?: DockerExecutorOptions["images"];
  limits?: DockerExecutorOptions["limits"];
}

const OPERATION = {
  baseline: "suite",
  red: "test",
  green: "test",
  repro: "repro",
  suite: "suite",
} as const;
const DIFF_COUNT = { baseline: 0, red: 1, green: 2, repro: 2, suite: 2 } as const;
const BASE = /^[a-f0-9]{40}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const TEST_PATH = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$/;
/** Used when a failed baseline or suite has no attributable failures. */
const UNATTRIBUTED = "suite-failed";
const MAX_TEST_FAILURE_BYTES = 1800;
// biome-ignore lint/suspicious/noControlCharactersInRegex: remove terminal escape sequences from test output
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
const FAILING = /^\s*(\d+) failing/;
const FAILURE = /^\s*(\d+)\) (.*)$/;

/** A tiny allowlisted projection of the Fixer test's Mocha failure block; never returns raw output. */
export function testFailureExcerpt(output: string): string | undefined {
  const lines = output.replace(ANSI, "").split("\n");
  const names: string[] = [];
  let assertion: string | undefined;
  let expected: string | undefined;
  let actual: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const heading = FAILING.exec(lines[i]);
    if (!heading) continue;
    const count = Math.min(10, Number(heading[1]));
    for (let n = 0; n < count && i + 1 < lines.length; n++) {
      while (i + 1 < lines.length && lines[i + 1].trim() === "") i++;
      const test = FAILURE.exec(lines[++i]);
      if (!test || Number(test[1]) !== n + 1) break;
      const parts = [test[2].trim()];
      while (!parts[parts.length - 1].endsWith(":") && i + 1 < lines.length && parts.length < 24) {
        parts.push(lines[++i].trim());
      }
      if (parts[parts.length - 1].endsWith(":")) names.push(parts.join(" ").slice(0, -1));
    }
    break;
  }
  for (const raw of lines) {
    const line = raw.trim();
    const message = /^(?:AssertionError(?:\s+\[[^\]]+\])?|Error):\s*(\S.{0,511})$/.exec(line);
    if (!assertion && message) assertion = message[1];
    const field = /^(expected|actual):\s*(\S.{0,511})$/.exec(line);
    if (field?.[1] === "expected" && !expected) expected = field[2];
    if (field?.[1] === "actual" && !actual) actual = field[2];
  }
  const diffHeader = lines.findIndex((line) => /actual - expected/.test(line));
  if ((!expected || !actual) && diffHeader >= 0) {
    const diffLines = lines.slice(diffHeader + 1);
    const plus = diffLines.find((line) => /^\s*\+\s/.test(line));
    const minus = diffLines.find((line) => /^\s*-\s/.test(line));
    if (!actual && plus) actual = plus.replace(/^\s*\+\s*/, "");
    if (!expected && minus) expected = minus.replace(/^\s*-\s*/, "");
  }
  if (names.length === 0 && !assertion && !expected && !actual) return undefined;
  const safe = (value: string) =>
    value
      .replace(/(?:[A-Za-z]:[\\/]|\/)(?:[^\s'"`()]+[\\/])*[^\s'"`()]+/g, "<path>")
      // biome-ignore lint/suspicious/noControlCharactersInRegex: strip control characters from output fields
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .slice(0, 512);
  const excerpt = [
    names.length ? `Failing test: ${names.map(safe).join("; ")}` : "Failing test: (name unavailable)",
    assertion ? `Assertion: ${safe(assertion)}` : undefined,
    expected ? `Expected: ${safe(expected)}` : undefined,
    actual ? `Actual: ${safe(actual)}` : undefined,
  ]
    .filter(Boolean)
    .join("\n");
  return Buffer.byteLength(excerpt, "utf8") <= MAX_TEST_FAILURE_BYTES
    ? excerpt
    : Buffer.from(excerpt, "utf8").subarray(0, MAX_TEST_FAILURE_BYTES).toString("utf8");
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const strings = (value: unknown, count: number): value is string[] =>
  Array.isArray(value) && value.length === count && value.every((x) => typeof x === "string");

/** Own copy of a request that is well formed and whose diff hashes match its diffs; else undefined. */
function checkRequest(value: unknown): StepRequest | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { step, operation, base, testPath, diffs, diffSha256 } = value as Record<string, unknown>;
  if (typeof step !== "string" || !Object.hasOwn(OPERATION, step)) return undefined;
  const name = step as StepName;
  if (operation !== OPERATION[name]) return undefined;
  if (typeof base !== "string" || !BASE.test(base)) return undefined;
  if (typeof testPath !== "string" || testPath.length > 512 || !TEST_PATH.test(testPath)) {
    return undefined;
  }
  const count = DIFF_COUNT[name];
  if (!strings(diffs, count) || !strings(diffSha256, count)) return undefined;
  if (diffs.some((diff, at) => diff.length === 0 || sha256(diff) !== diffSha256[at])) {
    return undefined;
  }
  return {
    step: name,
    operation: OPERATION[name],
    base,
    testPath,
    diffs: [...diffs],
    diffSha256: [...diffSha256],
  };
}

function checkOptions(options: StepExecutorOptions): void {
  if (!options || typeof options.runId !== "string" || !RUN_ID.test(options.runId)) {
    throw new Error("Invalid run ID");
  }
  if (typeof options.stateDir !== "string" || options.stateDir.length === 0) {
    throw new Error("A state directory is required");
  }
  if (typeof options.caseFiles !== "function" || typeof options.source !== "function") {
    throw new Error("caseFiles and source are required");
  }
  const { testCommand, failureSignature } = options;
  const word = (value: unknown) =>
    typeof value === "string" && value.length > 0 && value.length <= 512 && value.trim() === value;
  if (!Array.isArray(testCommand) || testCommand.length === 0 || !testCommand.every(word)) {
    throw new Error("A reviewed test command is required");
  }
  if (!word(failureSignature)) throw new Error("A failure signature is required");
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
  } finally {
    await file.close();
  }
  return hash.digest("hex");
}

/** Copies a prepared archive and fails unless the copied bytes are the ones that were hashed. */
async function copyVerified(from: string, to: string, expected: string): Promise<void> {
  const hash = createHash("sha256");
  const file = await open(from, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    await pipeline(
      file.createReadStream({ autoClose: false }),
      new Transform({
        transform(chunk: Buffer, _encoding, done) {
          hash.update(chunk);
          done(null, chunk);
        },
      }),
      createWriteStream(to, { flags: "wx", mode: 0o600 }),
    );
  } finally {
    await file.close();
  }
  if (hash.digest("hex") !== expected) {
    throw new SandboxError("setup_failed", "The prepared source changed after it was checked");
  }
}

interface Prepared {
  path: string;
  sha256: string;
}

export function createStepExecutor(options: StepExecutorOptions): StepExecute {
  checkOptions(options);
  const { runId, stateDir } = options;
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const pending = new Map<string, Prepared>();

  let started: Promise<DockerExecutor> | undefined;
  const executor = (): Promise<DockerExecutor> => {
    started ??= createDockerExecutor({
      stateDir,
      caseFiles: (manifest) => options.caseFiles(manifest),
      docker: options.docker,
      images: options.images,
      limits: options.limits,
      // The only source the executor may use is an archive this adapter prepared and hashed.
      source: async (_manifest, commit, destination) => {
        const prepared = pending.get(commit);
        if (!prepared) throw new SandboxError("invalid_input", "No prepared source for this build");
        await copyVerified(prepared.path, destination, prepared.sha256);
      },
    }).catch((error: unknown) => {
      started = undefined;
      throw error;
    });
    return started;
  };

  const result = (status: StepOutcome["status"], refs: readonly string[] = []): StepOutcome => ({
    status,
    evidenceRefs: refs.filter((ref) => DIGEST.test(ref)),
  });

  const failureIds = (name: StepName, output: string): string[] | undefined => {
    if (name !== "baseline" && name !== "suite") return [];
    let found: string[] = [];
    if (options.failureIds) {
      try {
        const parsed = options.failureIds(output);
        if (!Array.isArray(parsed) || parsed.length > 500) return undefined;
        if (!parsed.every((value) => id.safeParse(value).success)) return undefined;
        found = [...new Set(parsed)];
      } catch {
        return undefined;
      }
    }
    return found.length > 0 ? found : [UNATTRIBUTED];
  };

  const step = async (
    candidate: RegressionCase,
    raw: StepRequest,
    context: Parameters<StepExecute>[2],
  ): Promise<StepOutcome> => {
    if (context.signal.aborted) return result("cancelled");
    if (context.deadlineMs - Date.now() <= 0) return result("timeout");

    const request = checkRequest(raw);
    const parsed = RegressionCase.safeParse(candidate);
    if (!request || !parsed.success) return result("error");
    const item = parsed.data;
    // The sandbox must start from the case's own known-bad commit, and the suite and the repro
    // must be two different reviewed commands.
    if (item.bad !== request.base || same(item.suite, item.repro)) return result("error");

    const name = request.step;
    let command: string[] | undefined;
    if (name === "red" || name === "green") {
      command = options.testCommand.map((arg) => (arg === "{test}" ? request.testPath : arg));
      // A real, independent test: it names the approved file and is neither the repro nor the suite.
      if (!command.includes(request.testPath)) return result("error");
      if (same(command, item.suite) || same(command, item.repro)) return result("error");
    }
    const operation = name === "repro" ? "repro" : "suite";
    const manifest: RegressionCase = command ? { ...item, suite: command } : item;

    const exec = await executor();
    const dir = join(stateDir, "tmp", runId, `step-${randomBytes(8).toString("hex")}`);
    let commit: string | undefined;
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const archive = join(dir, "source.tar");
      let archiveSha256: string;
      try {
        await options.source(structuredClone(item), structuredClone(request), archive);
        if (!(await lstat(archive)).isFile()) return result("error");
        await checkSourceTar(archive, limits.archiveBytes);
        archiveSha256 = await hashFile(archive);
      } catch {
        return result("error");
      }

      // The build identity covers the base, the step, the applied diffs and the archive bytes, so
      // different bytes can never share a build. It stands in for the commit in the evidence.
      const identity = sha256(
        JSON.stringify([
          "kab-toota/verifier-step",
          ...[request.base, request.step, request.diffSha256, archiveSha256],
        ]),
      ).slice(0, 40);
      commit = identity;
      pending.set(identity, { path: archive, sha256: archiveSha256 });

      const environment = await exec.environment(manifest);
      const jobContext: JobContext = {
        runId,
        caseId: manifest.caseId,
        deadlineMs: context.deadlineMs,
        signal: context.signal,
        progress: () => {},
      };

      const built = await exec.execute({ manifest, operation: "build", commit }, jobContext);
      if (built.cancelled) return result("cancelled", built.evidenceRefs);
      if (built.timedOut) return result("timeout", built.evidenceRefs);
      if (built.exitCode !== 0) return result("error", built.evidenceRefs);

      const ran = await exec.execute({ manifest, operation, commit }, jobContext);
      const refs = [...built.evidenceRefs, ...ran.evidenceRefs];
      if (ran.cancelled) return result("cancelled", refs);
      if (ran.timedOut) return result("timeout", refs);

      // Evidence must belong to exactly this job, in exactly this environment, and the environment
      // must not have moved while the job ran.
      const fetch = async (
        list: string[],
        kind: "build" | "repro" | "suite",
      ): Promise<ExecutionEvidence | undefined> => {
        if (list.length !== 1) return undefined;
        try {
          const evidence = await exec.evidence.get(list[0]);
          const bound =
            evidence.caseId === manifest.caseId &&
            evidence.commit === identity &&
            evidence.operation === kind &&
            evidence.environment === environment &&
            same(evidence.command, manifest[kind]);
          return bound ? evidence : undefined;
        } catch {
          return undefined;
        }
      };
      const [buildEvidence, runEvidence] = await Promise.all([
        fetch(built.evidenceRefs, "build"),
        fetch(ran.evidenceRefs, operation),
      ]);
      if (!buildEvidence || !runEvidence) return result("error", refs);
      if ((await exec.environment(manifest)) !== environment) return result("error", refs);

      const { exitCode } = ran;
      // Not a test result: null, "not found"/"not executable", or killed by a signal.
      if (exitCode === null || exitCode >= 126) return result("error", refs);
      const applied = [...request.diffSha256];
      if (exitCode === 0) return { status: "passed", diffSha256: applied, evidenceRefs: refs };

      const ids = failureIds(name, runEvidence.output);
      if (!ids) return result("error", refs);
      const outcome: StepOutcome = { status: "failed", diffSha256: applied, evidenceRefs: refs };
      if (ids.length > 0) outcome.failureIds = ids;
      if (name === "green") outcome.testFailure = testFailureExcerpt(runEvidence.output);
      if (name === "red") {
        // Only the reviewed signature counts as the bug. Target text is matched, never returned.
        outcome.kind = runEvidence.output.includes(options.failureSignature) ? "expected" : "other";
      }
      return outcome;
    } catch (error) {
      // Setup problems fail closed; only problems of this machine propagate as infrastructure errors.
      if (error instanceof SandboxError && error.code !== "unavailable") return result("error");
      throw error;
    } finally {
      if (commit) {
        pending.delete(commit);
        await exec.discard(manifest, commit).catch(() => undefined);
      }
      await rm(dir, { recursive: true, force: true });
    }
  };

  // One sandbox job at a time: builds are keyed by bytes and never shared between steps.
  let tail: Promise<unknown> = Promise.resolve();
  return (item, request, context) => {
    const next = tail.then(() => step(item, request, context));
    tail = next.catch(() => undefined);
    return next;
  };
}
