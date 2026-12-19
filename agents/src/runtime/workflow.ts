import { createHash } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  id,
  InvestigationResult,
  MorningReport,
  PatchProposal,
  type RegressionCase,
  RunEvent,
  type Stage,
  VerificationResult,
} from "../../../contracts/index.js";
import { BudgetState, emptyBudget, spentMicros } from "./budget.js";
import { fixtureDriver } from "./fixtures.js";
import { openJournal } from "./journal.js";
import { freezeQueue, nextCase } from "./queue.js";
import type { RepairContext, RepairDriver } from "./repair.js";
import { runSteps } from "./omega.js";

const outcome = MorningReport.shape.cases.element;
const state = z.strictObject({
  events: z.array(RunEvent),
  results: z.array(outcome),
  active: z.strictObject({ caseId: id, deadlineMs: z.int().positive() }).optional(),
  budget: BudgetState,
  artifacts: z.record(id, z.string()),
  endpoints: z.boolean().optional(),
  investigation: InvestigationResult.optional(),
  patch: PatchProposal.optional(),
  verification: VerificationResult.optional(),
  report: MorningReport.optional(),
});
type State = z.infer<typeof state>;
type CaseOutcome = z.infer<typeof outcome>;

// Synthetic workers cannot certify a fix. Only the explicit sample preflight supplies a live driver.
export interface DemoWorkers {
  investigator: (item: RegressionCase) => Promise<boolean>;
  bisector: (item: RegressionCase) => Promise<InvestigationResult>;
  fixer: (
    result: InvestigationResult,
    attempt: number,
    feedback: string | null,
    context: RepairContext,
  ) => Promise<PatchProposal>;
  verifier: (patch: PatchProposal) => Promise<VerificationResult>;
  scribe: (item: RegressionCase, current: Readonly<State>) => Promise<CaseOutcome>;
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
}

function exportEvents(dir: string, events: RunEvent[]) {
  const file = join(dir, "events.jsonl");
  // Rebuild this small projection from the committed journal, even after a torn export.
  writeFileSync(`${file}.tmp`, `${events.map((event) => JSON.stringify(event)).join("\n")}\n`, {
    mode: 0o600,
  });
  renameSync(`${file}.tmp`, file);
}

export async function runDemo(options: DemoOptions): Promise<MorningReport | undefined> {
  const { stateDir, executionSha, resume, workers } = options;
  const runId = id.parse(options.runId);
  const queue = freezeQueue(options.queue, options.reserve);
  const targetMs = z
    .int()
    .nonnegative()
    .parse(options.targetMs ?? 0);
  const driver = options.driver ?? fixtureDriver;
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        version: 2,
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
    if (current.report) {
      exportEvents(dir, current.events);
      return current.report;
    }
    const record = (
      stage: RunEvent["stage"],
      event: RunEvent["event"],
      caseId: string | null = null,
      attempt = 1,
    ) => {
      const at = new Date(Date.now()).toISOString();
      const repair = stage === "fixer" && event === "completed" ? current.patch : undefined;
      current.events.push(
        RunEvent.parse({
          schemaVersion: 1,
          synthetic: true,
          runId,
          seq: current.events.length + 1,
          at,
          caseId,
          stage,
          event,
          attempt,
          status: repair?.status ?? event,
          summary: repair
            ? `Synthetic repair ${repair.status}; run spend (micros): ${spentMicros(current.budget) ?? "unknown"}`
            : `Synthetic ${stage} ${event}`,
          evidenceRefs:
            repair?.status === "proposed" ? [repair.test.ref, repair.implementation.ref] : [],
          ...(stage === "run" && event === "started" ? { executionSha } : {}),
          ...(event === "finished" ? { elapsedMs: current.report?.elapsedMs } : {}),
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
      const repair = (attempt: number) => [
        step(
          "fixer",
          async () => {
            const investigation = InvestigationResult.parse(current.investigation);
            const patch = PatchProposal.parse(
              await workers.fixer(investigation, attempt, current.verification?.feedback ?? null, {
                driver,
                deadlineMs,
                signal: options.signal,
                state: current,
                checkpoint: () => journal.commit(current),
              }),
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
            const verification = VerificationResult.parse(await workers.verifier(patch));
            match(verification);
            if (verification.attempt !== attempt || verification.decision === "ready_for_review")
              throw new Error("Demo cannot certify a repair or reuse a stale attempt");
            current.verification = verification;
          },
          attempt,
        ),
      ];
      await runSteps([
        step("investigator", async () => {
          current.endpoints = z.boolean().parse(await workers.investigator(item));
        }),
        step("bisector", async () => {
          const result = InvestigationResult.parse(await workers.bisector(item));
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
          current.investigation = result;
        }),
        ...repair(1),
        ...repair(2),
        step("scribe", async () => {
          const result = outcome.parse(await workers.scribe(item, current));
          if (
            result.caseId !== caseId ||
            result.decision !== (current.verification?.decision ?? "not_attempted") ||
            result.verdict !== (current.investigation?.verdict ?? "invalid")
          )
            throw new Error("Report does not match evidence");
          current.results.push(result);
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
      synthetic: true,
      start,
      end,
      elapsedMs: Date.parse(end) - Date.parse(start),
      costMicros: spentMicros(current.budget),
      interruptions: current.events.filter((e) => e.event === "resumed").length,
      totals: { cases: current.results.length, ready: 0 },
      cases: current.results,
    });
    record("run", "finished");
    return current.report;
  } finally {
    journal.close();
  }
}
