// The probe ledger: runs the repro on a commit, classifies what happened and saves the result
// before anyone acts on it. A saved observation is never run again.

import { z } from "zod";
import { id, type JobContext, type RegressionCase } from "../../../contracts/index.js";
import {
  commitSha,
  type ExecutionEvidence,
  type Executor,
  SandboxError,
} from "../execution/types.js";
import type { Journal } from "../runtime/journal.js";

const kinds = [
  "passed",
  "expected_failure",
  "unrelated_failure",
  "build_failed",
  "timed_out",
  "crashed",
  "sandbox_rejected",
] as const;

export const Observation = z.strictObject({
  commit: commitSha,
  /** 1 for the first run on this commit, 2 for an independent repeat, and so on. */
  trial: z.int().positive(),
  result: z.enum(["good", "bad", "skip"]),
  kind: z.enum(kinds),
  reason: z.string().min(1).max(400),
  durationMs: z.int().nonnegative(),
  evidenceRefs: z.array(id),
});
export type Observation = z.infer<typeof Observation>;

const Snapshot = z.strictObject({
  schemaVersion: z.literal(1),
  observations: z.array(Observation),
  bisectLog: z.string().nullable(),
});

/**
 * Work stopped before a verdict. Saved observations stay valid and a resume continues.
 * Every limit reports `why: "deadline"`; `limit` says which one: the case deadline, the local deep
 * budget or the deep revision cap.
 */
export class InvestigationStopped extends Error {
  readonly why: "cancelled" | "deadline";
  readonly limit: "case" | "budget" | "revisions";

  constructor(why: "cancelled" | "deadline", limit: "case" | "budget" | "revisions" = "case") {
    super(
      why === "cancelled"
        ? "Investigation cancelled"
        : limit === "budget"
          ? "Deep investigation time budget exhausted"
          : limit === "revisions"
            ? "Deep investigation revision cap reached"
            : "Case time budget exhausted",
    );
    this.name = "InvestigationStopped";
    this.why = why;
    this.limit = limit;
  }
}

type Classified = Pick<Observation, "result" | "kind" | "reason">;

/** Only the expected failure is bad. Anything that is not a clean pass or that failure is a skip. */
export function classify(
  evidence: Pick<
    ExecutionEvidence,
    "operation" | "exitCode" | "signal" | "timedOut" | "output" | "outputTruncated"
  >,
  failureSignature: string,
): Classified | undefined {
  const { operation, exitCode, signal, timedOut } = evidence;
  if (timedOut) return skip("timed_out", `${operation} timed out`);
  if (exitCode === 0 && signal === null)
    return operation === "build"
      ? undefined
      : { result: "good", kind: "passed", reason: "Repro passed" };
  if (operation === "build")
    return skip(
      "build_failed",
      `Build failed (${exitCode === null ? signal : `exit ${exitCode}`})`,
    );
  // 125-127 mean the command could not run. 137 is SIGKILL, usually the memory limit.
  if (signal !== null || exitCode === null || exitCode === 137)
    return skip("crashed", `Repro was killed (${signal ?? "SIGKILL"})`);
  if (exitCode >= 125 && exitCode <= 127)
    return skip("crashed", `Repro could not start (exit ${exitCode})`);
  if (evidence.output.includes(failureSignature))
    return { result: "bad", kind: "expected_failure", reason: "Repro failed as expected" };
  return skip(
    "unrelated_failure",
    `Repro failed (exit ${exitCode}) without the expected signature${
      evidence.outputTruncated ? "; output was truncated" : ""
    }`,
  );
}

function skip(kind: Observation["kind"], reason: string): Classified {
  return { result: "skip", kind, reason };
}

export interface LedgerOptions {
  manifest: RegressionCase;
  executor: Executor;
  environment: string;
  context: JobContext;
  journal: Pick<Journal, "read" | "commit">;
  /** Deep investigations only. Fast ledgers are unlimited apart from the case deadline. */
  limits?: { maxRevisions: number; budgetMs: number };
  /** Clock for durations and budgets. Tests inject one. */
  now?: () => number;
}

export class Ledger {
  readonly #options: LedgerOptions;
  readonly #observations: Observation[];
  #bisectLog: string | null;
  readonly #now: () => number;
  /** Local budget end for this process, from what earlier runs already spent. */
  readonly #localDeadlineMs: number;

  constructor(options: LedgerOptions) {
    this.#options = options;
    this.#now = options.now ?? (() => Date.now());
    const saved = options.journal.read();
    const snapshot = saved === undefined ? undefined : Snapshot.parse(saved);
    this.#observations = snapshot?.observations ?? [];
    this.#bisectLog = snapshot?.bisectLog ?? null;
    const keys = this.#observations.map((o) => `${o.commit}:${o.trial}`);
    if (new Set(keys).size !== keys.length) throw new Error("Saved ledger repeats an observation");
    this.#localDeadlineMs = options.limits
      ? this.#now() + Math.max(0, options.limits.budgetMs - this.spentMs)
      : Number.POSITIVE_INFINITY;
  }

  /** Testing time saved so far. It excludes downtime between restarts. */
  get spentMs(): number {
    return this.#observations.reduce((total, o) => total + o.durationMs, 0);
  }

  /** Distinct revisions with at least one saved observation. */
  get revisions(): number {
    return new Set(this.#observations.map((o) => o.commit)).size;
  }

  get all(): readonly Observation[] {
    return this.#observations;
  }

  get bisectLog(): string | null {
    return this.#bisectLog;
  }

  of(commit: string): Observation[] {
    return this.#observations.filter((o) => o.commit === commit);
  }

  saveBisectLog(log: string): void {
    this.#bisectLog = log;
    this.#save();
  }

  /** Returns the saved observation, or makes it in fresh sandboxes and saves it. */
  async observe(commit: string, trial: number): Promise<Observation> {
    const saved = this.#observations.find((o) => o.commit === commit && o.trial === trial);
    if (saved) return saved;

    const { manifest, executor, context } = this.#options;
    this.#checkBudget(commit);
    context.progress(`Testing ${commit.slice(0, 12)}, run ${trial}`);
    const started = this.#now();
    const evidenceRefs: string[] = [];
    let outcome: Classified | undefined;
    try {
      outcome =
        (await this.#run("build", commit, evidenceRefs)) ??
        (await this.#run("repro", commit, evidenceRefs));
    } catch (error) {
      if (!(error instanceof SandboxError) || error.code !== "setup_failed") throw error;
      outcome = skip("sandbox_rejected", "The sandbox could not unpack this commit");
    } finally {
      await executor.discard(manifest, commit);
    }
    if (outcome === undefined) throw new Error("Repro produced no outcome");

    const observation = Observation.parse({
      commit,
      trial,
      ...outcome,
      durationMs: this.#now() - started,
      evidenceRefs,
    });
    this.#observations.push(observation);
    this.#save();
    context.progress(`${commit.slice(0, 12)} is ${observation.result}: ${observation.reason}`);
    return observation;
  }

  async #run(
    operation: "build" | "repro",
    commit: string,
    evidenceRefs: string[],
  ): Promise<Classified | undefined> {
    const { manifest, executor, context, environment } = this.#options;
    const job = { manifest, operation, commit };
    // A job never outlives the local budget, which is itself inside the case deadline.
    const limited =
      this.#localDeadlineMs < context.deadlineMs
        ? { ...context, deadlineMs: this.#localDeadlineMs }
        : context;
    const result = await executor.execute(job, limited).catch((error: unknown) => {
      // One retry, and only when the job never ran.
      if (!(error instanceof SandboxError) || !error.retryable) throw error;
      this.#checkBudget();
      return executor.execute(job, limited);
    });
    if (result.cancelled) throw new InvestigationStopped("cancelled");
    // Running out of case or budget time says nothing about the commit, unlike its own timeout.
    if (result.timedOut && this.#now() >= context.deadlineMs)
      throw new InvestigationStopped("deadline");
    if (result.timedOut && this.#now() >= this.#localDeadlineMs)
      throw new InvestigationStopped("deadline", "budget");

    const [ref] = result.evidenceRefs;
    if (ref === undefined) throw new Error(`Missing evidence for ${operation}`);
    const evidence = await executor.evidence.get(ref);
    if (
      evidence.caseId !== manifest.caseId ||
      evidence.commit !== commit ||
      evidence.operation !== operation ||
      evidence.environment !== environment ||
      evidence.exitCode !== result.exitCode ||
      evidence.timedOut !== result.timedOut
    )
      throw new Error(`Evidence does not match the ${operation} of ${commit}`);
    evidenceRefs.push(...result.evidenceRefs);
    return classify(evidence, manifest.failureSignature);
  }

  /** `commit` is given when a first observation of it is about to be made. */
  #checkBudget(commit?: string): void {
    const { signal, deadlineMs } = this.#options.context;
    if (signal.aborted) throw new InvestigationStopped("cancelled");
    if (this.#now() >= deadlineMs) throw new InvestigationStopped("deadline");
    const { limits } = this.#options;
    if (!limits) return;
    if (this.#now() >= this.#localDeadlineMs) throw new InvestigationStopped("deadline", "budget");
    if (
      commit !== undefined &&
      this.of(commit).length === 0 &&
      this.revisions >= limits.maxRevisions
    )
      throw new InvestigationStopped("deadline", "revisions");
  }

  #save(): void {
    this.#options.journal.commit({
      schemaVersion: 1,
      observations: this.#observations,
      bisectLog: this.#bisectLog,
    });
  }
}
