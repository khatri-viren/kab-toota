// Connects the investigation parts for one run. Each method is a restartable stage: it takes the
// case lock, rebuilds a disposable history, continues from the saved ledger and cleans up.
// Restarting at any point repeats at most the one job that was in progress.

import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type DeepPolicy,
  InvestigationResult,
  id,
  type JobContext,
  RegressionCase,
} from "../../../contracts/index.js";
import { bisect, type Investigation } from "../bisector/index.js";
import type { Executor } from "../execution/types.js";
import { openHistory } from "../git/index.js";
import { type History, HistoryError } from "../git/types.js";
import { openJournal } from "../runtime/journal.js";
import { checkEndpoints } from "./index.js";
import { InvestigationStopped, Ledger } from "./ledger.js";

/** Writes a commit's tree as a tar file. The executor never sees the repository itself. */
export type SourceWriter = (
  manifest: RegressionCase,
  commit: string,
  destination: string,
) => Promise<void>;

export interface EngineOptions {
  runId: string;
  /** Private directory; ledgers live in `investigations/<runId>/<caseId>/`. */
  stateDir: string;
  /** Local path of a case's repository. It is only read. */
  repository: (manifest: RegressionCase) => string;
  createExecutor: (
    source: SourceWriter,
  ) => Promise<Executor & { reapOrphans?(runId: string): Promise<number> }>;
  /** Deadline, cancellation and progress for a case. `deadlineMs` is absolute epoch time. */
  context: (manifest: RegressionCase) => JobContext;
}

/**
 * Cases of one run must be investigated one at a time, as opening one removes sandboxes the run
 * left behind. `investigator` and `bisector` match the runtime's workers of the same names.
 */
export interface Engine {
  investigator(item: RegressionCase): Promise<boolean>;
  bisector(item: RegressionCase): Promise<InvestigationResult>;
  /** Both stages in one call, with the reason for the verdict. */
  investigate(item: RegressionCase): Promise<Investigation>;
}

const REJECTED_HISTORY = [
  "missing_commit",
  "not_ancestor",
  "unsupported_history",
  "shallow_source",
];

export async function createEngine(options: EngineOptions): Promise<Engine> {
  const runId = id.parse(options.runId);
  const open = new Map<string, History>();
  const executor = await options.createExecutor(async (manifest, commit, destination) => {
    const history = open.get(manifest.caseId);
    if (!history) throw new Error(`No open history for ${manifest.caseId}`);
    await history.archive(commit, destination);
  });

  async function withCase<T>(
    item: RegressionCase,
    work: (
      manifest: RegressionCase,
      history: History,
      ledger: Ledger,
      deep: DeepPolicy | undefined,
    ) => Promise<T>,
    rejected: (manifest: RegressionCase, error: HistoryError) => T,
  ): Promise<T> {
    const manifest = RegressionCase.parse(item);
    const context = options.context(manifest);
    if (context.runId !== runId || context.caseId !== manifest.caseId)
      throw new Error("Job context does not match the run and case");
    const environment = await executor.environment(manifest);
    // Fast cases keep their original identity. Deep settings are part of it, so a resume with other
    // settings is refused rather than mixed into the saved observations.
    const deep: DeepPolicy | undefined =
      context.policy?.mode === "deep" ? context.policy : undefined;
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          version: 1,
          runId,
          manifest,
          environment,
          ...(deep ? { deep: { maxRevisions: deep.maxRevisions, budgetMs: deep.budgetMs } } : {}),
        }),
      )
      .digest("hex");
    const cases = join(options.stateDir, "investigations", runId);
    const journal = openJournal(cases, manifest.caseId, fingerprint);
    // Safe to remove: the lock is held, so any history here belongs to a dead process.
    const dir = join(cases, manifest.caseId, "history.git");
    try {
      const ledger = new Ledger({
        manifest,
        executor,
        environment,
        context,
        journal,
        ...(deep ? { limits: { maxRevisions: deep.maxRevisions, budgetMs: deep.budgetMs } } : {}),
      });
      await executor.reapOrphans?.(runId);
      await rm(dir, { recursive: true, force: true });
      let history: History;
      try {
        history = await openHistory({
          source: options.repository(manifest),
          good: manifest.good,
          bad: manifest.bad,
          dir,
          signal: context.signal,
        });
      } catch (error) {
        if (error instanceof HistoryError && REJECTED_HISTORY.includes(error.code))
          return rejected(manifest, error);
        throw error;
      }
      open.set(manifest.caseId, history);
      return await work(manifest, history, ledger, deep);
    } catch (error) {
      // Cancelling also interrupts Git, which reports it in its own way.
      throw context.signal.aborted ? new InvestigationStopped("cancelled") : error;
    } finally {
      open.delete(manifest.caseId);
      await rm(dir, { recursive: true, force: true });
      journal.close();
    }
  }

  const investigate = (item: RegressionCase) =>
    withCase<Investigation>(
      item,
      (manifest, history, ledger, deep) =>
        bisect({ runId, manifest, history, ledger, ...(deep ? { deep } : {}) }),
      ({ caseId, good, bad }, error) => ({
        reason: error.message,
        result: InvestigationResult.parse({
          schemaVersion: 1,
          runId,
          caseId,
          good,
          bad,
          verdict: "invalid",
          culprit: null,
          parent: null,
          candidates: [],
          probes: [],
          durationMs: 0,
          evidenceRefs: [],
        }),
      }),
    );

  return {
    investigate,
    investigator: (item) =>
      withCase(
        item,
        async (manifest, _history, ledger) => (await checkEndpoints(ledger, manifest)).reproducible,
        () => false,
      ),
    bisector: async (item) => (await investigate(item)).result,
  };
}
