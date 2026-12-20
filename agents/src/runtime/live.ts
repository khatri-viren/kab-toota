import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  type InvestigationResult,
  id,
  type JobContext,
  type PatchProposal,
  type RegressionCase,
  type Stage,
} from "../../../contracts/index.js";
import { caseFilesDir, loadCase } from "../evaluation/cases.js";
import { createDockerExecutor } from "../execution/executor.js";
import type { RepairInput } from "../fixer/index.js";
import { LiveFixerError, loadCulpritDiff, loadRepairFiles, readSymptom } from "../fixer/live.js";
import { validRepairPaths } from "../fixer/paths.js";
import { git } from "../git/command.js";
import { createEngine, type EngineOptions } from "../investigator/engine.js";
import { InvestigationStopped } from "../investigator/ledger.js";
import { patchDigest } from "../verifier/index.js";
import { fixtureDriver } from "./fixtures.js";
import { generateRepair, type RepairDriver } from "./repair.js";
import type { ProposalDiffs } from "./services.js";
import type { VerificationServices } from "./verification.js";
import {
  type DemoWorkers,
  type DiagnosisOptions,
  runDiagnosis,
  runWithVerification,
} from "./workflow.js";

export interface LiveOptions {
  runId: string;
  caseIds: string[];
  reserveIds: string[];
  targetMs: number;
  resume: boolean;
  stopAfter?: Stage;
  signal: AbortSignal;
  investigationPolicy?: DiagnosisOptions["investigationPolicy"];
}

// The ledger owns observations. The Omega journal owns scheduling and the original
// case deadline, including across CLI invocations. No mutable global case context.
export function investigationWorkers(
  options: Omit<EngineOptions, "context">,
): DiagnosisOptions["workers"] {
  const engine = (context: JobContext) => createEngine({ ...options, context: () => context });
  return {
    async investigator(item, context) {
      const worker = await engine(context);
      try {
        if (await worker.investigator(item)) return true;
      } catch (error) {
        if (!(error instanceof InvestigationStopped) || error.why !== "deadline") throw error;
      }
      // Reconstruct the detailed rejection from cached endpoint observations. The
      // bisector's endpoint guard returns before opening a bisect session on failure.
      return (await worker.investigate(item)).result;
    },
    async bisector(item, context) {
      return (await engine(context)).bisector(item);
    },
  };
}

export function mirrorPath(item: RegressionCase) {
  const dir = resolve("agents/state/mirrors", `${id.parse(item.caseId)}.git`);
  if (!lstatSync(dir).isDirectory()) throw new Error("Expected a local case mirror");
  return dir;
}

export function dockerWorkers(runId: string) {
  const stateDir = resolve("agents/state");
  return investigationWorkers({
    runId,
    stateDir: join(stateDir, "live", runId),
    repository: mirrorPath,
    createExecutor: (source) =>
      createDockerExecutor({
        stateDir: join(stateDir, "sandbox"),
        source,
        caseFiles: (item) => caseFilesDir(resolve("cases"), item.caseId),
      }),
  });
}

/**
 * Injection points for offline tests and for a runner that keeps its state elsewhere. Every
 * field defaults to the production location, so the CLI path never sets any of them.
 */
export interface LiveEnvironment {
  /** Reviewed manifests, `<casesDir>/<caseId>.json`. */
  casesDir?: string;
  /** Private run state: the Omega journal, `events.jsonl` and, by default, the reports. */
  stateDir?: string;
  /** Git commit of this checkout. It is part of the journal fingerprint. */
  executionSha?: string;
  /** The investigation workers. Defaults to the Docker executor over local mirrors. */
  workers?: DiagnosisOptions["workers"];
}

async function prepare(options: LiveOptions, environment: LiveEnvironment) {
  const runId = id.parse(options.runId);
  const casesDir = environment.casesDir ?? resolve("cases");
  const manifest = (caseId: string) => loadCase(casesDir, id.parse(caseId));
  const executionSha =
    environment.executionSha ??
    (
      await git(["rev-parse", "HEAD"], { cwd: process.cwd(), signal: options.signal })
    ).stdout.trim();
  return {
    runId,
    queue: options.caseIds.map(manifest),
    reserve: options.reserveIds.map(manifest),
    executionSha,
    stateDir: environment.stateDir ?? resolve("agents/state/live"),
    workers: environment.workers ?? dockerWorkers(runId),
  };
}

/** Explicitly diagnosis-only. No model, upload or scanner credential is needed. */
export async function runLive(options: LiveOptions, environment: LiveEnvironment = {}) {
  const { runId, queue, reserve, executionSha, stateDir, workers } = await prepare(
    options,
    environment,
  );
  return runDiagnosis({
    runId,
    queue,
    reserve,
    targetMs: options.targetMs,
    signal: options.signal,
    resume: options.resume,
    stopAfter: options.stopAfter,
    investigationPolicy: options.investigationPolicy,
    executionSha,
    stateDir,
    workers,
  });
}

/** The two files a repair may change, as paths in the target repository. */
export interface RepairPaths {
  source: string;
  test: string;
  /** Reviewed marker that the Fixer's regression test must print on the bad base. */
  failureSignature: string;
}

export interface LiveVerifiedEnvironment extends LiveEnvironment {
  /** The bare mirror the Fixer reads. Defaults to `agents/state/mirrors/<caseId>.git`. */
  mirror?: (item: RegressionCase) => string;
  /** Replaces the B1 reader (`loadRepairFiles`) in offline tests only. */
  loadFiles?: typeof loadRepairFiles;
  /** Replaces the optional repair context reader (symptom note and culprit diff) in tests only. */
  loadContext?: (
    item: RegressionCase,
    repository: string,
    investigation: InvestigationResult,
    signal: AbortSignal,
  ) => Promise<RepairInput["context"]>;
  /** Where JSON and Markdown reports go. Defaults to `<stateDir>/<runId>/reports`. */
  reportsDir?: string;
}

export interface LiveVerifiedOptions extends LiveOptions {
  /** A trusted, non-demo driver. Nothing is read from the environment or built here. */
  driver: RepairDriver;
  /**
   * Trusted isolation and scanner adapters, supplied by the caller. Give exactly one of this and
   * `createServices`.
   */
  services?: VerificationServices;
  /**
   * Builds the services from the run's own proposals (for example `createLiveServices`). The
   * lookup answers `plan(item, digest)` from the proposal and diff artifacts committed to the
   * journal, so a resumed run does not depend on memory. It returns undefined for any other
   * case or digest.
   */
  createServices?: (diffs: ProposalDiffLookup) => VerificationServices;
  /**
   * Approved paths for every case in the queue and reserve that is not in `withoutRepair`, and for
   * no other case.
   */
  repairPaths: Readonly<Record<string, RepairPaths>>;
  /**
   * Queued cases explicitly run without an approved repair. They are investigated as usual; an
   * identified one fails repair with `invalid_repair_input` before any model call.
   */
  withoutRepair?: readonly string[];
  /** SHA-256 of further caller settings (model, scanner, test commands) a resume must match. */
  settingsDigest?: string;
}

/** The proposal's private test and implementation diffs for a case and proposal digest. */
export type ProposalDiffLookup = (
  item: RegressionCase,
  digest: string,
) => ProposalDiffs | undefined;

/** Fixer input problems that belong to one case. The case fails and the run continues. */
const CASE_INPUT_ERRORS: ReadonlySet<string> = new Set([
  "invalid_input",
  "invalid_path",
  "missing_file",
  "unsafe_file",
  "invalid_content",
  "bad_history",
]);

/** The reviewed repro's symptom note and culprit's diff are optional Fixer context. */
async function repairContext(
  casesDir: string,
  item: RegressionCase,
  repository: string,
  investigation: InvestigationResult,
  signal: AbortSignal,
): Promise<RepairInput["context"]> {
  let caseDir: string | undefined;
  try {
    caseDir = caseFilesDir(casesDir, item.caseId);
  } catch {
    caseDir = undefined;
  }
  const { culprit, parent } = investigation;
  const [symptom, culpritDiff] = await Promise.all([
    readSymptom(item, caseDir),
    culprit && parent ? loadCulpritDiff(item, repository, { culprit, parent }, signal) : null,
  ]);
  return { symptom, culpritDiff };
}

function failedRepair(investigation: InvestigationResult, attempt: number): PatchProposal {
  const { runId, caseId, bad } = investigation;
  return {
    schemaVersion: 1,
    runId,
    caseId,
    base: bad,
    attempt,
    status: "failed",
    reason: "invalid_repair_input",
  };
}

/**
 * Explicit opt-in for a real, verified run: only `live --repair` or code reaches it, no environment
 * variable or default does, and nothing is paid for or uploaded unless the caller's driver and
 * services do it. It composes the same reviewed manifests, real investigator, queue, journal and
 * Scribe as `runLive`, then adds repair and verification through `runWithVerification`. There is
 * no demo, fixture or sample fallback: the driver and services must be trusted adapters. Only an
 * `identified` verdict with boundary proof reaches the Fixer, which sees just the two approved
 * files as committed at the pinned `bad` commit. Every other verdict goes straight to the Scribe.
 */
export async function runLiveVerified(
  options: LiveVerifiedOptions,
  environment: LiveVerifiedEnvironment = {},
) {
  const { driver } = options;
  if (
    !driver ||
    typeof driver.invoke !== "function" ||
    driver.id === fixtureDriver.id ||
    driver.id.startsWith("sample-") ||
    (options.services === undefined) === (options.createServices === undefined)
  ) {
    throw new Error("A verified live run needs a trusted driver and verification services");
  }
  // The committed proposal being verified. Set by the workflow before every verification.
  let committed: { patch: PatchProposal; artifacts: Readonly<Record<string, string>> } | undefined;
  const diffs: ProposalDiffLookup = (item, digest) => {
    const patch = committed?.patch;
    const artifacts = committed?.artifacts;
    if (
      patch?.status !== "proposed" ||
      !artifacts ||
      patch.caseId !== item.caseId ||
      patchDigest(patch) !== digest
    ) {
      return undefined;
    }
    const test = artifacts[patch.test.ref];
    const implementation = artifacts[patch.implementation.ref];
    return typeof test === "string" && typeof implementation === "string"
      ? { test, implementation }
      : undefined;
  };
  const services = options.services ?? options.createServices?.(diffs);
  if (!services || typeof services.execute !== "function") {
    throw new Error("A verified live run needs a trusted driver and verification services");
  }
  const queued = new Set([...options.caseIds, ...options.reserveIds]);
  const withoutRepair = new Set(options.withoutRepair ?? []);
  if (
    [...withoutRepair].some(
      (caseId) => !queued.has(caseId) || Object.hasOwn(options.repairPaths, caseId),
    )
  ) {
    throw new Error("Cases without repair must be queued and have no repair paths");
  }
  if (options.settingsDigest !== undefined && !/^[a-f0-9]{64}$/.test(options.settingsDigest)) {
    throw new Error("Invalid settings digest");
  }
  const paths = new Map<string, RepairPaths>();
  for (const caseId of queued) {
    if (withoutRepair.has(caseId)) continue;
    const approved = options.repairPaths[caseId];
    if (
      !Object.hasOwn(options.repairPaths, caseId) ||
      !validRepairPaths(approved) ||
      typeof approved.failureSignature !== "string" ||
      approved.failureSignature.length === 0 ||
      approved.failureSignature.trim() !== approved.failureSignature
    ) {
      throw new Error(`Missing or unapproved repair paths for case ${caseId}`);
    }
    paths.set(caseId, { ...approved });
  }
  if (Object.keys(options.repairPaths).some((caseId) => !paths.has(caseId))) {
    throw new Error("Repair paths name a case that is not queued");
  }

  const { runId, queue, reserve, executionSha, stateDir, workers } = await prepare(
    options,
    environment,
  );
  const approvedFor = (caseId: string) => {
    const approved = paths.get(caseId);
    if (!approved) throw new Error("Unqueued case");
    return approved;
  };
  const manifests = new Map([...queue, ...reserve].map((item) => [item.caseId, item]));
  const sortedPaths = [...paths].sort(([a], [b]) => (a < b ? -1 : 1));
  // Unchanged for runs without the newer options, so their journals still resume.
  const policy =
    withoutRepair.size === 0 && options.settingsDigest === undefined
      ? JSON.stringify(sortedPaths)
      : JSON.stringify({
          paths: sortedPaths,
          withoutRepair: [...withoutRepair].sort((a, b) => (a < b ? -1 : Number(a > b))),
          settings: options.settingsDigest ?? null,
        });
  const mirror = environment.mirror ?? mirrorPath;
  const loadFiles = environment.loadFiles ?? loadRepairFiles;
  const casesDir = environment.casesDir ?? resolve("cases");
  const loadContext =
    environment.loadContext ??
    ((item, repository, investigation, signal) =>
      repairContext(casesDir, item, repository, investigation, signal));
  const bound: VerificationServices = {
    // Services pass through intact, including an optional `submit`: supplying it is the caller's
    // explicit opt-in. Only `plan` is wrapped, to pin the approved repair files.
    ...services,
    plan(item, digest) {
      const plan = services.plan(item, digest);
      const approved = approvedFor(item.caseId);
      if (plan.source !== approved.source || plan.test !== approved.test)
        throw new Error("Verification plan does not match the approved repair files");
      return plan;
    },
  };

  const fixer: DemoWorkers["fixer"] = async (investigation, attempt, feedback, context) => {
    const item = manifests.get(investigation.caseId);
    if (!item || investigation.verdict !== "identified") {
      throw new Error("Repair requires a proven regression boundary in a queued case");
    }
    if (withoutRepair.has(item.caseId)) return failedRepair(investigation, attempt);
    const signal = context.signal ?? new AbortController().signal;
    let files: Pick<RepairInput, "source" | "test">;
    try {
      const approved = approvedFor(item.caseId);
      files = await loadFiles(
        item,
        mirror(item),
        { source: approved.source, test: approved.test },
        signal,
      );
    } catch (error) {
      // Cancellation, a missing mirror and Git faults propagate, so the operator can repair the
      // environment and resume the same run. Only deterministic input problems fail the case.
      if (error instanceof LiveFixerError && CASE_INPUT_ERRORS.has(error.code)) {
        return failedRepair(investigation, attempt);
      }
      throw error;
    }
    const extra = await loadContext(item, mirror(item), investigation, signal);
    return generateRepair(
      {
        investigation,
        attempt,
        feedback,
        ...files,
        failureSignature: approvedFor(item.caseId).failureSignature,
        context: extra,
      },
      context,
    );
  };

  return runWithVerification({
    runId,
    queue,
    reserve,
    targetMs: options.targetMs,
    signal: options.signal,
    resume: options.resume,
    stopAfter: options.stopAfter,
    investigationPolicy: options.investigationPolicy,
    executionSha,
    stateDir,
    reportsDir: environment.reportsDir ?? join(stateDir, runId, "reports"),
    // Resuming with other approved paths or settings must fail the fingerprint check.
    binding: createHash("sha256").update(policy).digest("hex"),
    driver,
    services: bound,
    beforeVerify(patch, context) {
      committed = { patch, artifacts: context.artifacts };
    },
    workers: {
      investigator: workers.investigator,
      bisector: workers.bisector,
      fixer,
      synthetic: false,
    },
  });
}
