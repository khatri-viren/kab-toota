// Interfaces between the sandbox and the code that interprets its results.
// The shared, cross-team surface is `ExecuteJob` in contracts/; these types are private to the
// investigation engine. Execution reports what happened and never decides what it means.

import { z } from "zod";
import { type ExecuteJob, id, type RegressionCase } from "../../../contracts/index.js";

export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const commitSha = z.string().regex(/^[a-f0-9]{40}$/);

/** Private record behind an evidence reference. `output` is untrusted target output. */
export const ExecutionEvidence = z.strictObject({
  schemaVersion: z.literal(1),
  caseId: id,
  commit: commitSha,
  /** `test` and patched `repro` or `suite` runs come from `DockerExecutor.check`. */
  operation: z.enum(["build", "repro", "suite", "test"]),
  command: z.array(z.string()).min(1),
  /** Set by `check`: the diffs applied to `commit`, in order. */
  diffSha256: z.array(digest).max(2).optional(),
  /** Set by `check`: whether the build failed, so that `command` never ran. */
  buildFailed: z.boolean().optional(),
  /** The environment fingerprint the job ran under; see `Executor.environment`. */
  environment: digest,
  exitCode: z.int().nullable(),
  signal: z.string().nullable(),
  timedOut: z.boolean(),
  cancelled: z.boolean(),
  durationMs: z.int().nonnegative(),
  /** Interleaved stdout and stderr. When truncated, the head and tail are kept. */
  output: z.string(),
  outputTruncated: z.boolean(),
});
export type ExecutionEvidence = z.infer<typeof ExecutionEvidence>;

/** Content-addressed and private: a ref is the SHA-256 of the stored bytes, checked on read. */
export interface EvidenceStore {
  put(evidence: ExecutionEvidence): Promise<string>;
  /** Throws if the ref is malformed, missing, or its bytes no longer match. */
  get(ref: string): Promise<ExecutionEvidence>;
}

export interface Executor {
  /**
   * Runs one job in a fresh sandbox. `evidenceRefs[0]` is the job's `ExecutionEvidence`.
   * `repro` and `suite` start from the output of the last successful `build` of that commit.
   * `context.deadlineMs` is an absolute epoch time; a job gets the lesser of the time left and
   * `manifest.timeoutMs`. Infrastructure failures throw `SandboxError`; they are never results.
   */
  execute: ExecuteJob;
  /** Digest of everything that must match for two results to be comparable. */
  environment(manifest: RegressionCase): Promise<string>;
  /** Deletes the saved build output of a commit, if any. Evidence is kept. */
  discard(manifest: RegressionCase, commit: string): Promise<void>;
  readonly evidence: EvidenceStore;
}

export type SandboxErrorCode =
  /** Docker or this machine failed, for example because its disk is full. Retryable. */
  | "unavailable"
  /** The runtime is not in the approved image list, or its image is not present locally. */
  | "unsupported_runtime"
  /** `repro` or `suite` was requested for a commit without a successful build. */
  | "build_required"
  /** This commit does not fit the sandbox: its files are unsupported or exceed a limit. */
  | "setup_failed"
  /** Pinned repro files or dependencies are missing, unsafe, or changed after approval. */
  | "invalid_input";

export class SandboxError extends Error {
  readonly code: SandboxErrorCode;

  constructor(code: SandboxErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SandboxError";
    this.code = code;
  }

  get retryable(): boolean {
    return this.code === "unavailable";
  }
}
