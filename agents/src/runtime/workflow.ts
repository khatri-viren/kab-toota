import { createHash } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  InvestigationPolicy,
  InvestigationResult,
  id,
  type JobContext,
  MorningReport,
  PatchProposal,
  type RegressionCase,
  RunEvent,
  type Stage,
  VerificationResult,
} from "../../../contracts/index.js";
import { writeReport } from "../reporting/index.js";
import { describeCase, reconcile } from "../scribe/index.js";
import { BudgetState, emptyBudget, spendLabel, spentMicros } from "./budget.js";
import { fixtureDriver } from "./fixtures.js";
import { openJournal } from "./journal.js";
import { runSteps } from "./omega.js";
import { freezeQueue, nextCase } from "./queue.js";
import type { RepairContext, RepairDriver } from "./repair.js";
import {
  type VerificationContext,
  type VerificationServices,
  verificationProgress,
  verifyWithProgress,
} from "./verification.js";

const outcome = MorningReport.shape.cases.element;
const state = z.strictObject({
  events: z.array(RunEvent),
  results: z.array(outcome),
  active: z.strictObject({ caseId: id, deadlineMs: z.int().positive() }).optional(),
  budget: BudgetState,
  usageLimitReached: z.boolean().optional(),
  artifacts: z.record(id, z.string()),
  endpoints: z.boolean().optional(),
  investigation: InvestigationResult.optional(),
  patch: PatchProposal.optional(),
  verification: VerificationResult.optional(),
  verificationProgress: verificationProgress.optional(),
  report: MorningReport.optional(),
});
type State = z.infer<typeof state>;

// Synthetic workers cannot certify a fix. Only the explicit sample preflight supplies a live driver.
export interface DemoWorkers {
  investigator: (
    item: RegressionCase,
    context: JobContext,
  ) => Promise<boolean | InvestigationResult>;
  bisector: (item: RegressionCase, context: JobContext) => Promise<InvestigationResult>;
  fixer: (
    result: InvestigationResult,
    attempt: number,
    feedback: string | null,
    context: RepairContext,
  ) => Promise<PatchProposal>;
  verifier: (patch: PatchProposal, context: VerificationContext) => Promise<VerificationResult>;
}
export interface DemoOptions {
  stateDir: string;
  runId: string;
  executionSha: string;
  queue: RegressionCase[];
  reserve?: RegressionCase[];
  targetMs?: number;
  driver?: RepairDriver;
  signal?: AbortSignal;
  resume: boolean;
  stopAfter?: Stage;
  workers: DemoWorkers;
  /**
   * Investigation policy of each case, asked once for every queue and reserve case at start.
   * Absent or `fast` is the default. Only deep policies join the run's identity, so a resume must
   * present the same ones.
   */
  investigationPolicy?: (item: RegressionCase) => InvestigationPolicy;
}

function exportEvents(dir: string, events: RunEvent[]) {
  const file = join(dir, "events.jsonl");
  // Rebuild this small projection from the committed journal, even after a torn export.
  writeFileSync(`${file}.tmp`, `${events.map((event) => JSON.stringify(event)).join("\n")}\n`, {
    mode: 0o600,
  });
  renameSync(`${file}.tmp`, file);
}

export function runDemo(options: DemoOptions) {
  return runWorkflow(options, null);
}

/** Programmatic entry point only. No CLI flag can promote demo workers into real runs. */
export interface VerifiedOptions extends Omit<DemoOptions, "workers" | "driver"> {
  workers: Omit<DemoWorkers, "verifier"> & { synthetic: false };
  driver: RepairDriver;
  services: VerificationServices;
  reportsDir: string;
  /** Digest of caller policy (approved paths, upload opt-in). A resume must present the same one. */
  binding?: string;
  /**
   * Called with the journal-committed proposal and artifacts just before each verification, also
   * after a resume, so a service can answer from committed state rather than memory.
   */
  beforeVerify?: (patch: PatchProposal, context: VerificationContext) => void;
}
export function runWithVerification(options: VerifiedOptions) {
  const { services, reportsDir } = options;
  if (
    options.workers.synthetic !== false ||
    options.driver.id === fixtureDriver.id ||
    options.driver.id.startsWith("sample-") ||
    [...options.queue, ...(options.reserve ?? [])].some((item) =>
      item.repository.startsWith("fixture:"),
    )
  ) {
    throw new Error("A demo or preflight driver cannot verify real cases");
  }
  return runWorkflow(
    {
      ...options,
      workers: {
        ...options.workers,
        verifier: (patch, context) => {
          options.beforeVerify?.(patch, context);
          return verifyWithProgress(patch, context, services, false);
        },
      },
    },
    {
      servicesId: id.parse(services.id),
      reportsDir,
      binding: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional()
        .parse(options.binding),
    },
  );
}

export interface DiagnosisOptions extends Omit<DemoOptions, "workers" | "driver"> {
  workers: Pick<DemoWorkers, "investigator" | "bisector">;
}

/** No driver or verification callbacks exist in this mode. */
export function runDiagnosis(options: DiagnosisOptions) {
  if (
    [...options.queue, ...(options.reserve ?? [])].some((item) =>
      item.repository.startsWith("fixture:"),
    )
  )
    throw new Error("Fixture cases cannot run in live mode");
  return runWorkflow(options, {
    servicesId: "diagnosis-v1",
    reportsDir: join(options.stateDir, id.parse(options.runId), "reports"),
    diagnosisOnly: true,
  });
}

async function runWorkflow(
  options: DemoOptions | DiagnosisOptions,
  live: {
    servicesId: string;
    reportsDir: string;
    diagnosisOnly?: boolean;
    binding?: string;
  } | null,
): Promise<MorningReport | undefined> {
  const synthetic = live === null;
  const { stateDir, executionSha, resume, workers } = options;
  const runId = id.parse(options.runId);
  const queue = freezeQueue(options.queue, options.reserve);
  const targetMs = z
    .int()
    .nonnegative()
    .parse(options.targetMs ?? 0);
  const driver = "driver" in options && options.driver ? options.driver : fixtureDriver;
  const policies = new Map<string, InvestigationPolicy>();
  for (const item of [...queue.primary, ...queue.reserve]) {
    const policy = InvestigationPolicy.parse(
      options.investigationPolicy?.(item) ?? { mode: "fast" },
    );
    if (policy.mode === "deep" && synthetic)
      throw new Error("Deep investigation is not available for demo runs");
    policies.set(item.caseId, policy);
  }
  const deepPolicies = [...policies]
    .flatMap(([caseId, policy]) => (policy.mode === "deep" ? [{ caseId, ...policy }] : []))
    .sort((a, b) => (a.caseId < b.caseId ? -1 : 1));
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        version: 3,
        verifier: live?.servicesId ?? null,
        diagnosisOnly: live?.diagnosisOnly,
        ...(deepPolicies.length ? { investigation: deepPolicies } : {}),
        ...(live?.binding ? { binding: live.binding } : {}),
        executionSha,
        queue,
        targetMs,
        driver: driver.id,
        limits: driver.limits,
        maxMicros: driver.maxMicros,
      }),
    )
    .digest("hex");
  const journal = openJournal(stateDir, runId, fingerprint);
  const dir = join(stateDir, runId);
  try {
    const saved = journal.read();
    if (resume && saved === undefined) throw new Error("No checkpoint to resume");
    if (!resume && saved !== undefined) throw new Error("Run exists. Resume it or use a new ID.");
    const current: State =
      saved === undefined
        ? { events: [], results: [], budget: emptyBudget(), artifacts: {} }
        : state.parse(saved);
    function publish(report: MorningReport) {
      reconcile(report, current.events);
      writeReport(live?.reportsDir ?? join(dir, "reports"), report);
      return report;
    }
    if (current.report) {
      exportEvents(dir, current.events);
      return publish(current.report);
    }
    const record = (
      stage: RunEvent["stage"],
      event: RunEvent["event"],
      caseId: string | null = null,
      attempt = 1,
      progress?: string,
    ) => {
      const finished = stage === "run" && event === "finished" ? current.report : undefined;
      const at = finished?.end ?? new Date(Date.now()).toISOString();
      const repair = stage === "fixer" && event === "completed" ? current.patch : undefined;
      const verified =
        stage === "verifier" && event === "completed" ? current.verification : undefined;
      const label = synthetic ? "Synthetic " : "";
      current.events.push(
        RunEvent.parse({
          schemaVersion: 1,
          synthetic,
          runId,
          seq: current.events.length + 1,
          at,
          caseId,
          stage,
          event,
          attempt,
          status: verified?.decision ?? repair?.status ?? event,
          summary:
            progress ??
            (repair
              ? `${label}repair ${repair.status}${current.budget.calls.some((call) => call.caseId === caseId && call.estimated) ? "; usage_unresolved (estimated)" : ""}; run spend (micros): ${spendLabel(current.budget)}`
              : `${label}${stage} ${verified?.decision ?? event}`),
          ...(repair?.status === "failed" && repair.reasonCode
            ? { reasonCode: repair.reasonCode }
            : {}),
          evidenceRefs:
            repair?.status === "proposed"
              ? [repair.test.ref, repair.implementation.ref]
              : (verified?.evidenceRefs ??
                (event === "completed" && (stage === "investigator" || stage === "bisector")
                  ? current.investigation?.evidenceRefs
                  : undefined) ??
                []),
          ...(stage === "run" && event === "started" ? { executionSha } : {}),
          ...(finished ? { elapsedMs: finished.elapsedMs } : {}),
        }),
      );
      journal.commit(current);
      exportEvents(dir, current.events);
    };
    record("run", resume ? "resumed" : "started");
    const start = current.events[0].at;
    while (true) {
      options.signal?.throwIfAborted();
      // Once selected, a reserve case stays active even if a restart crosses the target.
      const item = nextCase(
        queue,
        current.results.map((r) => r.caseId),
        current.active ? 0 : Date.now() - Date.parse(start),
        targetMs,
      );
      if (!item) break;
      const { caseId } = item;
      current.active ??= { caseId, deadlineMs: Date.now() + 90 * 60_000 };
      if (current.active.caseId !== caseId) throw new Error("Mismatched active case");
      const deadlineMs = current.active.deadlineMs;
      let paused = false;
      const match = (result: { runId: string; caseId: string }) => {
        if (result.runId !== runId || result.caseId !== caseId)
          throw new Error("Mismatched handoff identity");
      };
      const step = (stage: Stage, execute: () => Promise<void>, attempt = 1) => ({
        id: `${stage}-${attempt}`,
        run: async () => {
          if (
            paused ||
            current.events.some(
              (e) =>
                e.caseId === caseId &&
                e.stage === stage &&
                e.attempt === attempt &&
                e.event === "completed",
            )
          )
            return;
          if (stage === "bisector" && !current.endpoints) return;
          if (
            stage === "fixer" &&
            (current.investigation?.verdict !== "identified" ||
              (attempt === 2 &&
                (current.verification?.decision !== "needs_work" ||
                  !current.verification.feedback)))
          )
            return;
          if (
            stage === "verifier" &&
            (current.patch?.status !== "proposed" || current.patch.attempt !== attempt)
          )
            return;
          options.signal?.throwIfAborted();
          record(stage, "started", caseId, attempt);
          await execute();
          record(stage, "completed", caseId, attempt);
          paused = options.stopAfter === stage;
        },
      });
      const job = (stage: "investigator" | "bisector"): JobContext => ({
        runId,
        caseId,
        deadlineMs,
        signal: options.signal ?? new AbortController().signal,
        ...(policies.get(caseId)?.mode === "deep" ? { policy: policies.get(caseId) } : {}),
        progress(summary) {
          // Do not project arbitrary repository output or worker text into public events.
          if (
            /^(?:Testing [a-f0-9]{12}, run [12]|Running (?:build|repro|suite) at [a-f0-9]{12})$/.test(
              summary,
            )
          )
            record(stage, "progress", caseId, 1, summary);
        },
      });
      const repair = (attempt: number) =>
        live?.diagnosisOnly || !("fixer" in workers)
          ? []
          : [
              step(
                "fixer",
                async () => {
                  const investigation = InvestigationResult.parse(current.investigation);
                  const patch = PatchProposal.parse(
                    await workers.fixer(
                      investigation,
                      attempt,
                      current.verification?.feedback ?? null,
                      {
                        driver,
                        deadlineMs,
                        signal: options.signal,
                        state: current,
                        checkpoint: () => journal.commit(current),
                      },
                    ),
                  );
                  match(patch);
                  if (patch.attempt !== attempt || patch.base !== item.bad)
                    throw new Error("Patch does not match requested base or attempt");
                  current.patch = patch;
                  delete current.verification;
                },
                attempt,
              ),
              step(
                "verifier",
                async () => {
                  const patch = PatchProposal.parse(current.patch);
                  const verification = VerificationResult.parse(
                    await workers.verifier(patch, {
                      item,
                      deadlineMs,
                      signal: options.signal ?? new AbortController().signal,
                      investigation: InvestigationResult.parse(current.investigation),
                      artifacts: current.artifacts,
                      progress: current.verificationProgress,
                      save(progress) {
                        current.verificationProgress = progress;
                        journal.commit(current);
                      },
                    }),
                  );
                  match(verification);
                  if (
                    verification.attempt !== attempt ||
                    (synthetic && verification.decision === "ready_for_review")
                  )
                    throw new Error("Demo cannot certify a repair or reuse a stale attempt");
                  current.verification = verification;
                  delete current.verificationProgress;
                },
                attempt,
              ),
            ];
      await runSteps([
        step("investigator", async () => {
          const endpoints = await workers.investigator(item, job("investigator"));
          if (typeof endpoints === "boolean") {
            current.endpoints = endpoints;
            return;
          }
          const result = InvestigationResult.parse(endpoints);
          match(result);
          if (
            result.good !== item.good ||
            result.bad !== item.bad ||
            result.verdict === "identified"
          )
            throw new Error("Invalid endpoint rejection");
          current.investigation = result;
          current.endpoints = false;
        }),
        step("bisector", async () => {
          const result = InvestigationResult.parse(await workers.bisector(item, job("bisector")));
          match(result);
          if (result.good !== item.good || result.bad !== item.bad)
            throw new Error("Mismatched endpoints");
          if (
            result.verdict === "identified" &&
            (!result.culprit ||
              !result.parent ||
              !result.probes.some((p) => p.commit === result.culprit && p.result === "bad") ||
              !result.probes.some((p) => p.commit === result.parent && p.result === "good"))
          )
            throw new Error("Missing boundary proof");
          // A deep result may not name a culprit that its own history contradicts.
          if (
            result.verdict === "identified" &&
            result.history &&
            (result.history.transitions.filter((t) => t.direction === "break").length !== 1 ||
              result.history.transitions.some((t) => t.direction === "fix"))
          )
            throw new Error("Contradictory history cannot be identified");
          current.investigation = result;
        }),
        ...repair(1),
        ...repair(2),
        step("scribe", async () => {
          current.results.push(
            describeCase(
              runId,
              item,
              {
                ...current,
                usageUnresolved: current.budget.calls.some(
                  (call) => call.caseId === caseId && call.estimated === true,
                ),
              },
              synthetic,
            ),
          );
          delete current.active;
          delete current.endpoints;
          delete current.investigation;
          delete current.patch;
          delete current.verification;
        }),
      ]);
      if (paused) return undefined;
    }
    const end = new Date(Date.now()).toISOString();
    current.report = MorningReport.parse({
      schemaVersion: 1,
      runId,
      executionSha,
      synthetic,
      start,
      end,
      elapsedMs: Date.parse(end) - Date.parse(start),
      costMicros: spentMicros(current.budget),
      interruptions: current.events.filter((e) => e.event === "resumed").length,
      totals: {
        cases: current.results.length,
        ready: current.results.filter((c) => c.decision === "ready_for_review").length,
      },
      cases: current.results,
    });
    record("run", "finished");
    return publish(current.report);
  } finally {
    journal.close();
  }
}
