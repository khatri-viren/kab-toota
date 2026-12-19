import { z } from "zod";
import type {
  InvestigationResult,
  PatchProposal,
  RegressionCase,
} from "../../../contracts/index.js";
import {
  type Receipt,
  receipt,
  type ScanResult,
  SubmissionDenied,
  submissionKey,
  type Target,
  target,
} from "../integrations/sonar/index.js";
import {
  type CallContext,
  type GateOutcome,
  outcomeSchema,
  patchDigest,
  type StepOutcome,
  type StepRequest,
  verifyPatch,
} from "../verifier/index.js";

export const verificationProgress = z.strictObject({
  binding: target.extend({
    candidate: target.shape.candidate.nullable(),
    source: z.string(),
    test: z.string(),
    attempt: z.int().min(1).max(2),
  }),
  checks: z.partialRecord(z.enum(["baseline", "red", "green", "repro", "suite"]), outcomeSchema),
  /** Written and checkpointed BEFORE any submission side effect; its presence forbids a second one. */
  intent: z
    .strictObject({
      key: z.string().regex(/^[a-f0-9]{64}$/),
      state: z.enum(["submitting", "denied", "submitted"]),
    })
    .optional(),
  pending: z.strictObject({ receipt, deadlineMs: z.int().positive() }).optional(),
});
type Progress = z.infer<typeof verificationProgress>;
export interface VerificationContext extends CallContext {
  item: RegressionCase;
  investigation: InvestigationResult;
  artifacts: Readonly<Record<string, string>>;
  progress?: Progress;
  save: (progress: Progress) => void;
}

/** Trusted adapters only. No command strings or scanner credentials enter the journal.
 * `lookup` is read-only. `submit` is optional opt-in: it runs at most once per target, only after
 * every test check passed and an intent was durably saved; an uncertain submission is reconciled
 * through `lookup` and never replayed. Without `submit` a missing receipt is simply missing. */
export interface VerificationServices {
  id: string;
  plan: (
    item: RegressionCase,
    digest: string,
  ) => {
    source: string;
    test: string;
    project: string;
    candidate: string | null;
  };
  execute: (
    item: RegressionCase,
    request: StepRequest,
    context: CallContext,
  ) => Promise<StepOutcome>;
  lookup: (expected: Target, context: CallContext) => Promise<Receipt | null>;
  submit?: (expected: Target, key: string, context: CallContext) => Promise<Receipt>;
  poll: (expected: Target, saved: Receipt, context: CallContext) => Promise<ScanResult | null>;
}

export async function verifyWithProgress(
  proposal: PatchProposal,
  context: VerificationContext,
  services: VerificationServices,
  synthetic: boolean,
) {
  if (proposal.status !== "proposed") throw new Error("Expected proposal");
  const digest = patchDigest(proposal);
  const binding = verificationProgress.shape.binding.parse({
    ...services.plan(context.item, digest),
    base: proposal.base,
    attempt: proposal.attempt,
    patchDigest: digest,
  });
  const progress: Progress = context.progress ?? { binding, checks: {} };
  if (JSON.stringify(progress.binding) !== JSON.stringify(binding))
    throw new Error("Verification inputs changed");
  // A journal write failure must propagate even though the Verifier treats service errors as unavailable.
  let writeFailure: Error | undefined;
  function save() {
    try {
      context.save(verificationProgress.parse(progress));
    } catch (error) {
      writeFailure = new Error("Cannot checkpoint verification", { cause: error });
      throw writeFailure;
    }
  }
  if (!context.progress) save();
  let metrics: string[] = [];
  const result = await verifyPatch(
    {
      proposal,
      investigation: context.investigation,
      artifacts: context.artifacts,
      approved: { source: binding.source, test: binding.test },
      project: binding.project,
      expectedCandidate: binding.candidate,
      synthetic,
      deadlineMs: context.deadlineMs,
      signal: context.signal,
    },
    {
      async execute(request, limits) {
        const cached = progress.checks[request.step];
        if (cached) return cached;
        const timeoutMs = Math.min(600_000, context.item.timeoutMs, limits.deadlineMs - Date.now());
        if (timeoutMs <= 0) return { status: "timeout", evidenceRefs: [] };
        const signal = AbortSignal.any([limits.signal, AbortSignal.timeout(timeoutMs)]);
        const deadlineMs = Math.min(Date.now() + timeoutMs, limits.deadlineMs);
        const outcome = outcomeSchema.parse(
          await services.execute(context.item, request, { signal, deadlineMs }),
        );
        signal.throwIfAborted();
        if (Date.now() >= deadlineMs) return { status: "timeout", evidenceRefs: [] };
        if (outcome.status === "passed" || outcome.status === "failed") {
          progress.checks[request.step] = outcome;
          save();
        }
        return outcome;
      },
      async gate(request, limits): Promise<GateOutcome> {
        /** Opt-in side effect. Intent is checkpointed first; an existing intent is never replayed. */
        async function submitOnce(
          expected: Target,
          context: CallContext,
        ): Promise<"ready" | "missing" | "error" | "stale" | "timeout"> {
          const { submit } = services;
          const passed = (step: "green" | "repro" | "suite") =>
            progress.checks[step]?.status === "passed";
          if (
            !submit ||
            progress.intent ||
            progress.checks.red?.status !== "failed" ||
            !passed("green") ||
            !passed("repro") ||
            !passed("suite") ||
            expected.project !== binding.project ||
            expected.candidate !== binding.candidate ||
            expected.base !== proposal.base ||
            expected.patchDigest !== digest ||
            expected.candidate === expected.base
          )
            return "missing";
          // Time spent in lookup counts: an expired budget never starts a side effect.
          if (context.signal.aborted || Date.now() >= context.deadlineMs) return "timeout";
          const key = submissionKey(expected);
          progress.intent = { key, state: "submitting" };
          save();
          let saved: Receipt;
          try {
            saved = receipt.parse(await submit(expected, key, context));
          } catch (error) {
            if (context.signal.aborted) throw error;
            const denied = error instanceof SubmissionDenied;
            if (denied) {
              progress.intent = { key, state: "denied" };
              save();
              return "error";
            }
            // Uncertain: the scanner may have accepted it. Reconcile by lookup only, never resubmit.
            let found: Receipt | null;
            try {
              found = await services.lookup(expected, context);
            } catch {
              return "missing";
            }
            context.signal.throwIfAborted();
            if (!found) return "missing";
            saved = receipt.parse(found);
          }
          if (
            saved.base !== expected.base ||
            saved.candidate !== expected.candidate ||
            saved.project !== expected.project ||
            saved.patchDigest !== expected.patchDigest
          )
            return "stale";
          progress.intent = { key, state: "submitted" };
          progress.pending = {
            receipt: saved,
            deadlineMs: Math.min(limits.deadlineMs, Date.now() + 600_000),
          };
          save();
          return "ready";
        }
        const expected = target.parse({ ...request, candidate: binding.candidate });
        if (!progress.pending) {
          const saved = await services.lookup(expected, limits);
          limits.signal.throwIfAborted();
          if (saved) {
            progress.pending = {
              receipt: receipt.parse(saved),
              deadlineMs: Math.min(limits.deadlineMs, Date.now() + 600_000),
            };
            save();
          } else {
            const submitted = await submitOnce(expected, limits);
            if (submitted !== "ready") return { status: submitted };
          }
        }
        if (!progress.pending) return { status: "missing" };
        const { receipt: saved, deadlineMs } = progress.pending;
        if (deadlineMs <= Date.now()) return { status: "timeout" };
        if (
          saved.base !== expected.base ||
          saved.candidate !== expected.candidate ||
          saved.project !== expected.project ||
          saved.patchDigest !== expected.patchDigest
        )
          return { status: "stale" };
        const analysis = await services.poll(expected, saved, { ...limits, deadlineMs });
        if (!analysis || Date.now() >= deadlineMs) return { status: "missing" };
        const { gate, ...identity } = analysis.scan;
        if (gate === "not_run") return { status: "missing" };
        metrics = analysis.failedMetrics
          .filter((name) => /^new_[a-z_]{1,48}$/.test(name))
          .slice(0, 5);
        return { ...identity, status: gate };
      },
    },
  );
  if (writeFailure) throw writeFailure;
  context.signal.throwIfAborted();
  if (result.scan?.gate === "fail") {
    // An old failing gate alone is not evidence that this repair introduced a new problem.
    result.feedback = metrics.length
      ? `Address these failing new-code checks: ${metrics.join(", ")}.`
      : null;
  }
  return result;
}
