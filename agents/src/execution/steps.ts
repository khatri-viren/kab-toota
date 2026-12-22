// The Verifier's executor: applies its diffs to the known-bad tree on the host, then builds and
// runs one step in a fresh sandbox. Outcomes report what ran; the Verifier decides what it means.

import { z } from "zod";
import type { JobContext, RegressionCase } from "../../../contracts/index.js";
import type { CallContext, StepName, StepOutcome, StepRequest } from "../verifier/index.js";
import {
  type CheckJob,
  type CheckResult,
  DEFAULT_LIMITS,
  type DockerExecutor,
} from "./executor.js";
import { sha256 } from "./files.js";
import { type FileDiff, parseDiff, patchTree, safePath } from "./patch.js";
import { commitSha, type ExecutionEvidence, SandboxError } from "./types.js";

const repoPath = z.string().refine(safePath, "Expected a plain relative path");

/** Per-case repair settings, approved with the case. */
export const RepairConfig = z
  .strictObject({
    /** The only implementation file a diff may change. */
    source: repoPath,
    /** The only test file a diff may change or create. */
    test: repoPath,
    /** Runs one test file; every `{test}` element is replaced by the request's test path. */
    testCommand: z
      .array(z.string().min(1).max(512))
      .min(1)
      .max(64)
      .refine((command) => command.includes("{test}"), "testCommand needs a {test} element"),
    /** What a failing red run of `testCommand` must print; required by the live verified CLI. */
    failureSignature: z
      .string()
      .min(1)
      .max(512)
      .refine((text) => text.trim() === text, "failureSignature must be trimmed")
      .optional(),
  })
  .refine((config) => config.source !== config.test, "source and test must differ");
export type RepairConfig = z.infer<typeof RepairConfig>;

export type StepRunner = (
  item: RegressionCase,
  request: StepRequest,
  context: CallContext,
) => Promise<StepOutcome>;

export interface StepRunnerOptions {
  executor: Pick<DockerExecutor, "check" | "evidence">;
  /** Writes the commit's complete tree to `destination` as a tar file, like `History.archive`. */
  source(manifest: RegressionCase, commit: string, destination: string): Promise<void>;
  repair(item: RegressionCase): RepairConfig | undefined;
  /** Labels the sandboxes, so that `reapOrphans(runId)` can find them. */
  runId: string;
  /** Cap for the source and patched archives. Defaults to the executor's default. */
  archiveBytes?: number;
  progress?(summary: string): void;
}

const OPERATIONS: Record<StepName, StepRequest["operation"]> = {
  baseline: "suite",
  red: "test",
  green: "test",
  repro: "repro",
  suite: "suite",
};

/** Stands for a failed build in `failureIds`. Title ids are hex, so it cannot collide. */
export const BUILD_FAILED_ID = "build-failed";
const MAX_FAILURE_IDS = 500;
// biome-ignore lint/suspicious/noControlCharactersInRegex: matches terminal escape sequences
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
const FAILING = /^\s*(\d+) failing/;
const FAILURE = /^\s*(\d+)\) (.*)$/;

/**
 * Opaque ids of the failing tests in mocha `spec` output: a truncated SHA-256 of each title path
 * listed after `N failing`. Undefined unless every listed failure was parsed.
 */
export function failureIds(output: string): string[] | undefined {
  const lines = output.replace(ANSI, "").split("\n");
  const ids = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const failing = FAILING.exec(lines[i]);
    if (!failing) continue;
    const count = Number(failing[1]);
    let found = 0;
    for (let j = i + 1; j < lines.length && found < count && !FAILING.test(lines[j]); j++) {
      const start = FAILURE.exec(lines[j]);
      if (!start || Number(start[1]) !== found + 1) continue;
      // Mocha prints the title path one level per line; the last one ends with a colon.
      const parts = [start[2].trim()];
      while (!parts[parts.length - 1].endsWith(":") && j + 1 < lines.length && parts.length < 32) {
        parts.push(lines[++j].trim());
      }
      const title = parts.join("\n").slice(0, -1);
      if (!parts[parts.length - 1].endsWith(":") || parts.includes("")) return undefined;
      ids.add(sha256(title).slice(0, 32));
      found++;
    }
    if (found !== count) return undefined;
  }
  return ids.size > 0 && ids.size <= MAX_FAILURE_IDS ? [...ids] : undefined;
}

/** Why a red step failed: the test ran and failed, it never ran, or something else. */
export function redKind(
  evidence: Pick<ExecutionEvidence, "buildFailed" | "exitCode" | "output">,
): NonNullable<StepOutcome["kind"]> {
  if (evidence.buildFailed) return "setup";
  // 126 and 127: the command could not be run.
  if (evidence.exitCode === 126 || evidence.exitCode === 127) return "setup";
  const text = evidence.output.replace(ANSI, "");
  // Indentation only: `\s` would also span line breaks and rescan every run of blank lines.
  const failing = /^[^\S\r\n\u2028\u2029]*(\d+) failing/m.exec(text);
  if (!failing) return "setup";
  const loadError = /SyntaxError|Cannot find module/.exec(text);
  if (loadError && loadError.index < failing.index) return "setup";
  // 128 and above: killed, for example by the memory limit.
  if (evidence.exitCode !== null && evidence.exitCode >= 128) return "other";
  return Number(failing[1]) > 0 ? "expected" : "other";
}

interface Prepared {
  diffs: FileDiff[];
  hashes: string[];
  testCommand?: string[];
}

function prepare(request: StepRequest, config: unknown): Prepared | undefined {
  const parsed = RepairConfig.safeParse(config);
  if (!parsed.success) return undefined;
  const repair = parsed.data;
  const { step, operation, base, diffs, diffSha256, testPath } = request;
  if (!Object.hasOwn(OPERATIONS, step) || OPERATIONS[step] !== operation) return undefined;
  if (!commitSha.safeParse(base).success) return undefined;
  if (!Array.isArray(diffs) || !Array.isArray(diffSha256)) return undefined;
  if (diffs.length !== diffSha256.length || diffs.length > 2) return undefined;
  const hashes: string[] = [];
  const files: FileDiff[] = [];
  for (const [index, diff] of diffs.entries()) {
    if (typeof diff !== "string" || sha256(diff) !== diffSha256[index]) return undefined;
    try {
      files.push(parseDiff(diff, repair));
    } catch (error) {
      if (error instanceof SandboxError) return undefined;
      throw error;
    }
    hashes.push(diffSha256[index]);
  }
  if (operation !== "test") return { diffs: files, hashes };
  if (testPath !== repair.test) return undefined;
  const testCommand = repair.testCommand.map((arg) => (arg === "{test}" ? testPath : arg));
  return { diffs: files, hashes, testCommand };
}

/** Returns the `VerificationServices.execute` callback backed by a Docker executor. */
export function createStepRunner(options: StepRunnerOptions): StepRunner {
  const archiveBytes = options.archiveBytes ?? DEFAULT_LIMITS.archiveBytes;
  return async (item, request, context) => {
    const prepared = prepare(request, options.repair(item));
    // Refused before anything runs, so there is no evidence.
    if (!prepared) return { status: "error", evidenceRefs: [] };
    const { diffs, hashes, testCommand } = prepared;
    const { base, operation } = request;
    const job: CheckJob = {
      manifest: item,
      commit: base,
      operation,
      testCommand,
      diffSha256: hashes,
      async tree(destination) {
        const original = `${destination}.base`;
        await options.source(item, base, original);
        await patchTree(original, destination, diffs, archiveBytes);
      },
    };
    const jobContext: JobContext = {
      runId: options.runId,
      caseId: item.caseId,
      deadlineMs: context.deadlineMs,
      signal: context.signal,
      progress: options.progress ?? (() => {}),
    };

    let result: CheckResult;
    try {
      result = await options.executor.check(job, jobContext).catch((error: unknown) => {
        // One retry, and only when the job never ran.
        if (!(error instanceof SandboxError) || !error.retryable) throw error;
        if (context.signal.aborted || Date.now() >= context.deadlineMs) throw error;
        return options.executor.check(job, jobContext);
      });
    } catch (error) {
      if (error instanceof SandboxError) return { status: "error", evidenceRefs: [] };
      throw error;
    }

    const [ref] = result.evidenceRefs;
    const evidence = await options.executor.evidence.get(ref);
    if (
      evidence.caseId !== item.caseId ||
      evidence.commit !== base ||
      evidence.operation !== operation ||
      JSON.stringify(evidence.diffSha256) !== JSON.stringify(hashes) ||
      evidence.exitCode !== result.exitCode
    ) {
      throw new Error(`Evidence does not match the ${request.step} check`);
    }
    const evidenceRefs = [ref];
    if (evidence.cancelled) return { status: "cancelled", evidenceRefs };
    if (evidence.timedOut) return { status: "timeout", evidenceRefs };
    const diffSha256 = [...hashes];
    if (evidence.exitCode === 0 && !evidence.buildFailed) {
      return { status: "passed", diffSha256, evidenceRefs };
    }
    const failed = { status: "failed", diffSha256, evidenceRefs } as const;
    if (request.step === "red") return { ...failed, kind: redKind(evidence) };
    if (request.step === "baseline" || request.step === "suite") {
      const ids = evidence.buildFailed ? [BUILD_FAILED_ID] : failureIds(evidence.output);
      return ids ? { ...failed, failureIds: ids } : { status: "error", evidenceRefs };
    }
    return failed;
  };
}
