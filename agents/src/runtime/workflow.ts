import { createHash } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  id,
  InvestigationResult,
  MorningReport,
  PatchProposal,
  RegressionCase,
  RunEvent,
  type Stage,
  VerificationResult,
} from "../../../contracts/index.js";
import { openJournal } from "./journal.js";
import { runSteps } from "./omega.js";

const outcome = MorningReport.shape.cases.element;
const state = z.strictObject({
  events: z.array(RunEvent),
  results: z.array(outcome),
  endpoints: z.boolean().optional(),
  investigation: InvestigationResult.optional(),
  patch: PatchProposal.optional(),
  verification: VerificationResult.optional(),
  report: MorningReport.optional(),
});
type State = z.infer<typeof state>;
type CaseOutcome = z.infer<typeof outcome>;

// Only deterministic, replay-safe workers are permitted in the demo. No credentials or live targets.
export interface DemoWorkers {
  investigator: (item: RegressionCase) => Promise<boolean>;
  bisector: (item: RegressionCase) => Promise<InvestigationResult>;
  fixer: (
    result: InvestigationResult,
    attempt: number,
    feedback: string | null,
  ) => Promise<PatchProposal>;
  verifier: (patch: PatchProposal) => Promise<VerificationResult>;
  scribe: (item: RegressionCase, current: Readonly<State>) => Promise<CaseOutcome>;
}
export interface DemoOptions {
  stateDir: string;
  runId: string;
  executionSha: string;
  queue: RegressionCase[];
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
  const queue = z.array(RegressionCase).min(1).parse(options.queue);
  if (new Set(queue.map((item) => item.caseId)).size !== queue.length)
    throw new Error("Duplicate case IDs");
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ version: 1, executionSha, queue }))
    .digest("hex");
  const journal = openJournal(stateDir, runId, fingerprint);
  const dir = join(stateDir, runId);
  try {
    const saved = journal.read();
    if (resume && saved === undefined) throw new Error("No checkpoint to resume");
    if (!resume && saved !== undefined) throw new Error("Run exists. Resume it or use a new ID.");
    const current: State = saved === undefined ? { events: [], results: [] } : state.parse(saved);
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
      const at = new Date().toISOString();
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
          status: event,
          summary: `Synthetic ${stage} ${event}`,
          evidenceRefs: [],
          ...(stage === "run" && event === "started" ? { executionSha } : {}),
          ...(event === "finished" ? { elapsedMs: current.report?.elapsedMs } : {}),
        }),
      );
      journal.commit(current);
      exportEvents(dir, current.events);
    };
    record("run", resume ? "resumed" : "started");
    for (const item of queue.slice(current.results.length)) {
      const { caseId } = item;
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
              (attempt === 2 && current.verification?.decision !== "needs_work"))
          )
            return;
          if (
            stage === "verifier" &&
            (current.patch?.status !== "proposed" || current.patch.attempt !== attempt)
          )
            return;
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
              await workers.fixer(investigation, attempt, current.verification?.feedback ?? null),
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
          delete current.endpoints;
          delete current.investigation;
          delete current.patch;
          delete current.verification;
        }),
      ]);
      if (paused) return undefined;
    }
    const start = current.events[0].at;
    const end = new Date().toISOString();
    current.report = MorningReport.parse({
      schemaVersion: 1,
      runId,
      executionSha,
      synthetic: true,
      start,
      end,
      elapsedMs: Date.parse(end) - Date.parse(start),
      costMicros: 0,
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
