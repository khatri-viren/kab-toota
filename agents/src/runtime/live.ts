import { lstatSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type InvestigationResult,
  id,
  type JobContext,
  type PatchProposal,
  type RegressionCase,
} from "../../../contracts/index.js";
import { caseFilesDir } from "../evaluation/cases.js";
import { createDockerExecutor, type DockerExecutor } from "../execution/executor.js";
import { createStepRunner, RepairConfig, type StepRunner } from "../execution/steps.js";
import type { Executor } from "../execution/types.js";
import { openHistory } from "../git/index.js";
import { type History, HistoryError } from "../git/types.js";
import { isLiveModel, runTirion, type SampleProfile } from "../integrations/tirion/index.js";
import { createEngine, type Engine, type SourceWriter } from "../investigator/engine.js";
import { generateRepair, type RepairDriver } from "./repair.js";
import type { VerificationServices } from "./verification.js";
import type { DemoWorkers } from "./workflow.js";

/** PLAN.md §11: the Fixer may read at most this much of each approved file. */
const MAX_SOURCE_BYTES = 24 * 1024;
const CASE_BUDGET_MS = 90 * 60_000;

export interface LiveDriverOptions {
  profile: SampleProfile;
  /** Must be listed in `liveModels[profile]`. */
  model: string;
  /** Run, case and Tirion ceiling. Each call reserves half of it. */
  runMicros: number;
  invoke?: typeof runTirion;
}

/** Read-only Tirion requests in an empty directory. Subscription usage is never known. */
export function liveDriver({
  profile,
  model,
  runMicros,
  invoke = runTirion,
}: LiveDriverOptions): RepairDriver {
  if (!isLiveModel(profile, model)) throw new Error(`Unsupported model for ${profile}: ${model}`);
  if (!Number.isSafeInteger(runMicros) || runMicros < 2)
    throw new Error("The budget must be an integer of at least 2 micros");
  return {
    id: `live-${profile}-${model}-v1`,
    maxMicros: Math.floor(runMicros / 2),
    limits: {
      runMicros,
      caseMicros: runMicros,
      providerMicros: { tirion: runMicros, omega: 0 },
      backupMicros: 0,
    },
    async invoke(prompt, signal) {
      const cwd = await mkdtemp(join(tmpdir(), "kab-toota-live-"));
      try {
        const result = await invoke({ cwd, prompt, signal, timeoutSeconds: 900, profile, model });
        return { result, actualMicros: null };
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    },
  };
}

/** Typed seam for a trusted target scanner. Nothing here submits code. */
export interface SonarHook {
  project: string;
  organization: string;
  /** Candidate SHA from a trusted submission receipt, if any. */
  candidate?: (item: RegressionCase, digest: string) => string | null;
  lookup: VerificationServices["lookup"];
  poll: VerificationServices["poll"];
}

export type LiveExecutor = Executor &
  Pick<DockerExecutor, "check"> & { reapOrphans?(runId: string): Promise<number> };

export interface LiveOptions {
  runId: string;
  /** Private run directory for investigation ledgers and temporary histories. */
  stateDir: string;
  /** Docker executor state, where `prefetch` keeps dependencies. Defaults to `<stateDir>/sandbox`. */
  sandboxDir?: string;
  casesDir: string;
  /** Full clones, read as `<mirrorsDir>/<caseId>.git`. */
  mirrorsDir: string;
  /** Cases whose two approved files may be sent to the model (PLAN.md §11). */
  approvedSources: readonly string[];
  signal?: AbortSignal;
  progress?: (summary: string) => void;
  sonar?: SonarHook;
  /** Defaults to a Docker executor. */
  createExecutor?: (source: SourceWriter, stateDir: string) => Promise<LiveExecutor>;
}

/** `<casesDir>/<caseId>/repair.json`, or undefined when the case has none. */
export function readRepairConfig(casesDir: string, caseId: string): RepairConfig | undefined {
  const file = join(casesDir, id.parse(caseId), "repair.json");
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile()) throw new Error(`Not a regular file: ${file}`);
  return RepairConfig.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function liveWorkers(options: LiveOptions): {
  workers: Omit<DemoWorkers, "verifier"> & { synthetic: false };
  services: VerificationServices;
} {
  const runId = id.parse(options.runId);
  const { stateDir, casesDir, mirrorsDir, sonar } = options;
  const approved = new Set(options.approvedSources.map((caseId) => id.parse(caseId)));
  const signal = options.signal ?? new AbortController().signal;
  const progress = options.progress ?? (() => {});
  const mirror = (caseId: string) => join(mirrorsDir, `${id.parse(caseId)}.git`);
  const config = (item: RegressionCase) => readRepairConfig(casesDir, item.caseId);

  async function withHistory<T>(
    item: Pick<RegressionCase, "caseId" | "good" | "bad">,
    work: (history: History) => Promise<T>,
  ): Promise<T> {
    const root = join(stateDir, "histories");
    await mkdir(root, { recursive: true, mode: 0o700 });
    const dir = await mkdtemp(join(root, `${id.parse(item.caseId)}-`));
    try {
      const history = await openHistory({
        source: mirror(item.caseId),
        good: item.good,
        bad: item.bad,
        dir: join(dir, "history.git"),
        signal,
      });
      return await work(history);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  // One executor serves both the investigation and the Verifier, so evidence shares one store.
  let engineSource: SourceWriter | undefined;
  let executor: Promise<LiveExecutor> | undefined;
  const sandbox = () =>
    (executor ??= (
      options.createExecutor ??
      ((source, dir) =>
        createDockerExecutor({
          stateDir: dir,
          source,
          caseFiles: (item) => caseFilesDir(casesDir, item.caseId),
        }))
    )(async (manifest, commit, destination) => {
      if (!engineSource) throw new Error("No investigation is in progress");
      await engineSource(manifest, commit, destination);
    }, options.sandboxDir ?? join(stateDir, "sandbox")));

  const deadlines = new Map<string, number>();
  let engine: Promise<Engine> | undefined;
  const investigation = () =>
    (engine ??= createEngine({
      runId,
      stateDir,
      repository: (manifest) => mirror(manifest.caseId),
      createExecutor: async (source) => {
        engineSource = source;
        return sandbox();
      },
      context: (manifest): JobContext => {
        if (!deadlines.has(manifest.caseId))
          deadlines.set(manifest.caseId, Date.now() + CASE_BUDGET_MS);
        return {
          runId,
          caseId: manifest.caseId,
          deadlineMs: deadlines.get(manifest.caseId) as number,
          signal,
          progress,
        };
      },
    }));

  async function readApproved(result: InvestigationResult, repair: RepairConfig) {
    try {
      return await withHistory(result, async (history) => ({
        source: await history.readFile(result.bad, repair.source, MAX_SOURCE_BYTES),
        test: await history.readFile(result.bad, repair.test, MAX_SOURCE_BYTES),
      }));
    } catch (error) {
      if (!(error instanceof HistoryError)) throw error;
      return /is larger than/.test(error.message) ? "source_too_large" : "invalid_repair_input";
    }
  }

  let runner: StepRunner | undefined;
  return {
    workers: {
      synthetic: false,
      investigator: async (item) => (await investigation()).investigator(item),
      bisector: async (item) => (await investigation()).bisector(item),
      async fixer(result, attempt, feedback, context) {
        const failed = (reason: string): PatchProposal => ({
          schemaVersion: 1,
          runId: result.runId,
          caseId: result.caseId,
          base: result.bad,
          attempt,
          status: "failed",
          reason,
        });
        if (!approved.has(result.caseId)) return failed("source_not_approved");
        let repair: RepairConfig | undefined;
        try {
          repair = readRepairConfig(casesDir, result.caseId);
        } catch {
          return failed("invalid_repair_config");
        }
        if (!repair) return failed("no_repair_config");
        const files = await readApproved(result, repair);
        if (typeof files === "string") return failed(files);
        return generateRepair(
          {
            investigation: result,
            attempt,
            feedback,
            source: { path: repair.source, content: files.source },
            test: { path: repair.test, content: files.test },
          },
          context,
        );
      },
    },
    services: {
      id: sonar ? "docker-steps-sonar-v1" : "docker-steps-v1",
      plan(item, digest) {
        const repair = config(item);
        if (!repair) throw new Error(`No repair config for ${item.caseId}`);
        return {
          source: repair.source,
          test: repair.test,
          project: sonar?.project ?? "not-configured",
          candidate: sonar?.candidate?.(item, digest) ?? null,
        };
      },
      async execute(item, request, context) {
        runner ??= createStepRunner({
          executor: await sandbox(),
          runId,
          progress,
          repair: config,
          source: (manifest, commit, destination) =>
            withHistory(manifest, (history) => history.archive(commit, destination)),
        });
        return runner(item, request, context);
      },
      // Without a trusted scanner the gate is missing, so the decision stays `unverified`.
      lookup: async (expected, context) => (sonar ? sonar.lookup(expected, context) : null),
      poll: async (expected, saved, context) =>
        sonar ? sonar.poll(expected, saved, context) : null,
    },
  };
}
