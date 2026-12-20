import { z } from "zod";

export const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.int().nonnegative();
const text = z.string().trim().min(1).max(512);
const refs = z.array(id);
const command = z.array(text).min(1);
const version = { schemaVersion: z.literal(1) };
const identity = { ...version, runId: id, caseId: id };
const endpoints = { good: sha, bad: sha };
export const stages = ["investigator", "bisector", "fixer", "verifier", "scribe"] as const;
export type Stage = (typeof stages)[number];

export const RegressionCase = z.strictObject({
  ...version,
  caseId: id,
  repository: text,
  ...endpoints,
  runtime: text,
  build: command,
  repro: command,
  suite: command,
  failureSignature: text,
  timeoutMs: z.int().positive().max(600000),
});
export type RegressionCase = z.infer<typeof RegressionCase>;

const probe = z.strictObject({
  commit: sha,
  result: z.enum(["good", "bad", "skip"]),
  reason: text,
});
const verdict = z.enum(["identified", "ambiguous", "flaky", "invalid", "untestable"]);

/** How a case is investigated. Fast is the default; deep adds bounded probes across the history. */
export const DEEP_DEFAULTS = { maxRevisions: 120, budgetMs: 65 * 60_000 } as const;
export const InvestigationPolicy = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("fast") }),
  z.strictObject({
    mode: z.literal("deep"),
    /** Distinct revisions tested, counting endpoints and ordinary bisection. */
    maxRevisions: z.int().min(2).max(1000),
    /** Local testing budget. It never extends the case deadline. */
    budgetMs: z.int().positive().max(86_400_000),
  }),
]);
export type InvestigationPolicy = z.infer<typeof InvestigationPolicy>;
export type DeepPolicy = Extract<InvestigationPolicy, { mode: "deep" }>;
export function deepPolicy(overrides: Partial<Omit<DeepPolicy, "mode">> = {}): DeepPolicy {
  return InvestigationPolicy.parse({ mode: "deep", ...DEEP_DEFAULTS, ...overrides }) as DeepPolicy;
}

/** Public by construction: counts and commit IDs only, never target output. */
export const HistoryCoverage = z.strictObject({
  mode: z.literal("deep"),
  maxRevisions: z.int().positive(),
  budgetMs: z.int().positive(),
  /** Why probing ended. `completed` means no untested revision is left in the interval. */
  stopped: z.enum(["completed", "revision_cap", "time_budget", "case_deadline", "not_run"]),
  /** Revisions in the interval, both endpoints included. */
  revisions: count,
  tested: count,
  good: count,
  bad: count,
  /** Revisions that could not be judged (build failure, unrelated failure, rejected sandbox). */
  skipped: count,
  /** Revisions whose only runs timed out or crashed. */
  errored: count,
  untested: count,
  /** True only when every revision in the interval was judged. Never inferred from a cap. */
  exhaustive: z.boolean(),
  /** Changes of result between consecutive judged revisions. `between` is what lies in between. */
  transitions: z.array(
    z.strictObject({
      from: sha,
      to: sha,
      direction: z.enum(["break", "fix"]),
      between: count,
      adjacent: z.boolean(),
    }),
  ),
  /** Largest runs of untested revisions, at most 20. */
  gaps: z.array(z.strictObject({ after: sha, before: sha, untested: count })).max(20),
  gapCount: count,
});
export type HistoryCoverage = z.infer<typeof HistoryCoverage>;

export const InvestigationResult = z.strictObject({
  ...identity,
  ...endpoints,
  verdict,
  culprit: sha.nullable(),
  parent: sha.nullable(),
  candidates: z.array(sha),
  probes: z.array(probe),
  durationMs: count,
  evidenceRefs: refs,
  /** Present only for deep investigations. */
  history: HistoryCoverage.optional(),
});
export type InvestigationResult = z.infer<typeof InvestigationResult>;

const artifact = z.strictObject({ ref: id, sha256: digest });
const attempt = z.int().min(1).max(2);
export const RepairFailureCode = z.enum([
  "invalid_proposal_format",
  "invalid_proposal_path",
  "invalid_proposal_size",
  "invalid_proposal_edit_count",
  "invalid_proposal_edit_shape",
  "invalid_proposal_edit_match",
  "invalid_proposal_content",
  "invalid_proposal_unchanged",
]);
export type RepairFailureCode = z.infer<typeof RepairFailureCode>;
const patch = { ...identity, base: sha, attempt };
export const PatchProposal = z.discriminatedUnion("status", [
  z.strictObject({
    ...patch,
    status: z.literal("proposed"),
    test: artifact,
    implementation: artifact,
  }),
  z.strictObject({
    ...patch,
    status: z.literal("failed"),
    reason: text,
    reasonCode: RepairFailureCode.optional(),
  }),
]);
export type PatchProposal = z.infer<typeof PatchProposal>;

const check = z.enum(["pass", "fail", "not_run"]);
const decision = z.enum(["ready_for_review", "needs_work", "unverified", "not_attempted"]);
export const VerificationResult = z.strictObject({
  ...identity,
  attempt,
  decision,
  baseline: check.optional(),
  before: check,
  after: check,
  repro: check,
  suite: check,
  scan: z
    .strictObject({
      project: text,
      analysisId: id,
      base: sha,
      candidate: sha,
      patchDigest: digest,
      gate: check,
    })
    .nullable(),
  feedback: z.string().trim().min(1).max(2048).nullable(),
  evidenceRefs: refs,
});
export type VerificationResult = z.infer<typeof VerificationResult>;

export const RunEvent = z.strictObject({
  ...identity,
  caseId: id.nullable(),
  seq: z.int().positive(),
  at: z.iso.datetime(),
  stage: z.enum(["run", ...stages]),
  event: z.enum(["started", "progress", "completed", "skipped", "failed", "resumed", "finished"]),
  attempt,
  status: id,
  summary: text,
  reasonCode: RepairFailureCode.optional(),
  evidenceRefs: refs,
  executionSha: sha.optional(),
  elapsedMs: count.optional(),
  synthetic: z.boolean(),
});
export type RunEvent = z.infer<typeof RunEvent>;

// Public projections never copy worker output, commands, repository URLs or model text.
const caseEvidence = z.strictObject({
  ...endpoints,
  culprit: sha.nullable(),
  parent: sha.nullable(),
  candidates: z.array(sha),
  probes: z.array(
    probe.omit({ reason: true }).extend({
      skipReason: z
        .enum([
          "build_failed",
          "timeout",
          "missing_dependency",
          "unrelated_failure",
          "unclassified",
        ])
        .optional(),
    }),
  ),
  investigationMs: count.nullable(),
  patch: z.strictObject({ attempt, test: artifact, implementation: artifact }).nullable(),
  checks: VerificationResult.pick({
    baseline: true,
    before: true,
    after: true,
    repro: true,
    suite: true,
  }).nullable(),
  scan: VerificationResult.shape.scan,
  history: HistoryCoverage.optional(),
});

export const MorningReport = z.strictObject({
  ...version,
  runId: id,
  executionSha: sha,
  synthetic: z.boolean(),
  start: z.iso.datetime(),
  end: z.iso.datetime(),
  elapsedMs: count,
  costMicros: count.nullable(),
  interruptions: count,
  totals: z.strictObject({ cases: count, ready: count }),
  cases: z.array(
    z.strictObject({
      caseId: id,
      verdict,
      decision,
      evidenceRefs: refs,
      risks: z.array(text),
      nextAction: text,
      evidence: caseEvidence.optional(),
    }),
  ),
});
export type MorningReport = z.infer<typeof MorningReport>;

// Runtime validators and the JSON Schema exports share one source of truth.
export const contracts = {
  RegressionCase,
  InvestigationResult,
  PatchProposal,
  VerificationResult,
  RunEvent,
  MorningReport,
};

export interface JobContext {
  runId: string;
  caseId: string;
  deadlineMs: number;
  signal: AbortSignal;
  progress: (summary: string) => void;
  /** Set by the workflow for deep investigations only; absent means fast. */
  policy?: InvestigationPolicy;
}
export type ExecuteJob = (
  job: { manifest: RegressionCase; operation: "build" | "repro" | "suite"; commit: string },
  context: JobContext,
) => Promise<{
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  cancelled: boolean;
  durationMs: number;
  evidenceRefs: string[];
}>;
