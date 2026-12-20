/**
 * CLI wiring for `live --repair`: the real investigator, the Tirion driver with an explicit model,
 * the Docker verification services and, when asked for, the SonarCloud scanner. Everything here is
 * reviewed configuration; nothing comes from the model or the target.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { id, type RegressionCase } from "../../../contracts/index.js";
import { caseFilesDir, loadCase } from "../evaluation/cases.js";
import { RepairConfig } from "../execution/steps.js";
import { validRepairPaths } from "../fixer/paths.js";
import {
  MUSTACHE_REPOSITORY,
  MUSTACHE_SONAR_PROJECT,
  type TargetScanner,
} from "../integrations/sonar/index.js";
import {
  createSonarScanner,
  PRODUCT_PROJECT,
  type SonarScannerOptions,
} from "../integrations/sonar/scan.js";
import {
  createTirionRepairDriver,
  type TirionClient,
  type TirionDriverOptions,
} from "../integrations/tirion/driver.js";
import type { SampleProfile } from "../integrations/tirion/index.js";
import type { BudgetLimits } from "../runtime/budget.js";
import {
  type LiveOptions,
  type LiveVerifiedEnvironment,
  type ProposalDiffLookup,
  type RepairPaths,
  runLiveVerified,
} from "../runtime/live.js";
import type { RepairDriver } from "../runtime/repair.js";
import { createLiveServices, createSourceWriter, type LiveCase } from "../runtime/services.js";
import type { StepRequest } from "../verifier/index.js";

/** Long enough for complete replacements of both files; Plan §11 caps a call at 15 minutes. */
export const REPAIR_TIMEOUT_SECONDS = 900;
/** Placeholder analysis project when no scanner is configured; such cases end `unverified`. */
export const UNSCANNED_PROJECT = "kab-toota-unscanned";

export interface RepairSettings {
  profile: SampleProfile;
  model: string;
  budgetMicros: number;
  estimateMicros?: number;
  approveSource: string[];
  /**
   * Target scanning. Only the listed `cases` (each also in `approveSource`) are scanned and
   * uploaded; every other approved case ends `unverified` at best.
   */
  sonar?: { project: string; organization: string; cases: string[] };
}

export interface VerifiedRunOptions {
  runId: string;
  caseIds: string[];
  reserveIds: string[];
  targetMs: number;
  resume: boolean;
  stopAfter?: "investigator" | "bisector" | "scribe";
  signal: AbortSignal;
  investigationPolicy?: LiveOptions["investigationPolicy"];
  repair: RepairSettings;
  /** Required when `repair.sonar` is set. Never logged or persisted. */
  token?: string;
}

/** Test seams. The CLI sets none of them. */
export interface VerifiedRunDependencies {
  casesDir?: string;
  /** Private state root, default `agents/state`. */
  stateRoot?: string;
  environment?: LiveVerifiedEnvironment;
  client?: TirionClient;
  docker?: string;
  tmpDir?: string;
  request?: typeof fetch;
  /** Replaces the Docker-backed scanner adapter in offline tests. */
  createScanner?: (options: SonarScannerOptions) => TargetScanner;
}

function filesOf(casesDir: string, caseId: string): string {
  const dir = caseFilesDir(casesDir, id.parse(caseId));
  if (!dir) throw new Error(`Case ${caseId} has no reviewed case files`);
  return dir;
}

/** The reviewed `cases/<caseId>/repair.json`, which must name a failure signature. */
export function loadRepairCase(casesDir: string, caseId: string) {
  const file = join(filesOf(casesDir, caseId), "repair.json");
  const config = RepairConfig.parse(JSON.parse(readFileSync(file, "utf8")));
  if (!config.failureSignature || !validRepairPaths(config)) {
    throw new Error(`Repair configuration for case ${caseId} is not approved`);
  }
  return { ...config, failureSignature: config.failureSignature };
}

export function budgetLimits(
  budgetMicros: number,
  estimateMicros?: number,
): { limits: BudgetLimits; maxMicros: number } {
  return {
    limits: {
      runMicros: budgetMicros,
      caseMicros: budgetMicros,
      providerMicros: { tirion: budgetMicros, omega: 0 },
      backupMicros: 0,
    },
    maxMicros: estimateMicros ?? Math.floor(budgetMicros / 2),
  };
}

/**
 * Subscription use: a fresh, empty temporary workspace per call, read-only ask mode as the driver
 * runs it, and no verified cost. Without an explicit estimate the reservation stays outstanding.
 */
export function freshWorkspaceDriver(
  options: Omit<TirionDriverOptions, "workspace" | "trustedIsolation" | "accounting">,
  tmpDir = tmpdir(),
): RepairDriver {
  const settings = {
    ...options,
    trustedIsolation: true as const,
    accounting: () => null,
  };
  // Validates the options once and fixes the identity, limits and reservation.
  const template = createTirionRepairDriver({ ...settings, workspace: tmpDir });
  return {
    id: template.id,
    limits: template.limits,
    maxMicros: template.maxMicros,
    async invoke(prompt, signal) {
      const workspace = mkdtempSync(join(tmpDir, "kab-tirion-"));
      try {
        return await createTirionRepairDriver({ ...settings, workspace }).invoke(prompt, signal);
      } finally {
        rmSync(workspace, { recursive: true, force: true });
      }
    },
  };
}

/** The commit a `git archive` tar names in its global header, if any. */
async function archiveCommit(path: string): Promise<string | undefined> {
  const file = await open(path, "r");
  try {
    const block = Buffer.alloc(1024);
    const { bytesRead } = await file.read(block, 0, 1024, 0);
    if (bytesRead < 1024 || block[156] !== 0x67) return undefined;
    return /(?:^|\n)\d+ comment=([a-f0-9]{40})\n/.exec(block.toString("latin1", 512, 1024))?.[1];
  } finally {
    await file.close();
  }
}

const sortedIds = (ids: readonly string[]) => [...ids].sort((a, b) => (a < b ? -1 : Number(a > b)));

function settingsDigest(
  options: VerifiedRunOptions,
  cases: Readonly<Record<string, LiveCase>>,
): string {
  const { profile, model, budgetMicros, estimateMicros, sonar } = options.repair;
  // Code-unit order, the same as the default sort, so existing digests do not change.
  const sorted = Object.keys(cases)
    .sort((a, b) => (a < b ? -1 : Number(a > b)))
    .map((caseId) => [caseId, cases[caseId]]);
  return createHash("sha256")
    .update(
      JSON.stringify({
        profile,
        model,
        budgetMicros,
        estimateMicros,
        timeoutSeconds: REPAIR_TIMEOUT_SECONDS,
        cases: sorted,
        sonar: sonar
          ? {
              project: sonar.project,
              organization: sonar.organization,
              cases: sortedIds(sonar.cases),
            }
          : null,
      }),
    )
    .digest("hex");
}

export async function runVerifiedLive(
  options: VerifiedRunOptions,
  dependencies: VerifiedRunDependencies = {},
) {
  const { repair } = options;
  const casesDir = dependencies.casesDir ?? resolve("cases");
  const stateRoot = dependencies.stateRoot ?? resolve("agents/state");
  const queued = [...options.caseIds, ...options.reserveIds];
  if (repair.approveSource.some((caseId) => !queued.includes(caseId))) {
    throw new Error("Approved cases must be queued");
  }
  if (repair.sonar && (!options.token || repair.sonar.project === PRODUCT_PROJECT)) {
    throw new Error("A non-product Sonar project and a token are required for scanning");
  }
  const scanned = repair.sonar?.cases ?? [];
  if (
    repair.sonar &&
    (repair.sonar.project !== MUSTACHE_SONAR_PROJECT ||
      scanned.length === 0 ||
      new Set(scanned).size !== scanned.length ||
      scanned.some((caseId) => !repair.approveSource.includes(caseId)))
  ) {
    throw new Error("Scanned cases must be explicitly approved for the Mustache project");
  }

  const cases: Record<string, LiveCase> = {};
  const repairPaths: Record<string, RepairPaths> = {};
  for (const caseId of repair.approveSource) {
    const config = loadRepairCase(casesDir, caseId);
    cases[caseId] = {
      source: config.source,
      test: config.test,
      // Only selected cases may name the scan project; the rest cannot be routed to it.
      project: scanned.includes(caseId)
        ? (repair.sonar?.project ?? UNSCANNED_PROJECT)
        : UNSCANNED_PROJECT,
      testCommand: config.testCommand,
      failureSignature: config.failureSignature,
    };
    repairPaths[caseId] = {
      source: config.source,
      test: config.test,
      failureSignature: config.failureSignature,
    };
  }
  const manifests = new Map<string, RegressionCase>(
    repair.approveSource.map((caseId) => [caseId, loadCase(casesDir, caseId)]),
  );
  if (scanned.some((caseId) => manifests.get(caseId)?.repository !== MUSTACHE_REPOSITORY)) {
    throw new Error("Scanned cases must be explicitly approved for the Mustache project");
  }

  const { limits, maxMicros } = budgetLimits(repair.budgetMicros, repair.estimateMicros);
  const driver = freshWorkspaceDriver(
    {
      profile: repair.profile,
      model: repair.model,
      limits,
      maxMicros,
      estimateMicros: repair.estimateMicros,
      timeoutSeconds: REPAIR_TIMEOUT_SECONDS,
      ...(dependencies.client ? { client: dependencies.client } : {}),
    },
    dependencies.tmpDir,
  );

  const approved = (item: RegressionCase) => cases[item.caseId];
  const mirror = dependencies.environment?.mirror;
  const createServices = (diffs: ProposalDiffLookup) => {
    const scanner =
      repair.sonar && options.token
        ? (() => {
            const write = createSourceWriter({ approved, mirror, tmpDir: dependencies.tmpDir });
            const adapter = (dependencies.createScanner ?? createSonarScanner)({
              project: repair.sonar.project,
              organization: repair.sonar.organization,
              token: options.token,
              stateDir: join(stateRoot, "sonar"),
              docker: dependencies.docker,
              request: dependencies.request,
              async tree(expected, which, destination) {
                // The one approved case whose committed proposal has this digest.
                const matches = [...manifests.values()].flatMap((item) => {
                  // Only a selected case may become a scan tree.
                  if (!scanned.includes(item.caseId)) return [];
                  const found = item.bad === expected.base && diffs(item, expected.patchDigest);
                  return found ? [{ item, found }] : [];
                });
                if (matches.length !== 1) throw new Error("No verified candidate for this target");
                const { item, found } = matches[0];
                const diffsFor = which === "base" ? [] : [found.test, found.implementation];
                const step: StepRequest = {
                  step: which === "base" ? "baseline" : "green",
                  operation: which === "base" ? "suite" : "test",
                  base: item.bad,
                  testPath: cases[item.caseId].test,
                  diffs: diffsFor,
                  diffSha256: diffsFor.map((diff) =>
                    createHash("sha256").update(diff, "utf8").digest("hex"),
                  ),
                };
                await write(item, step, destination);
                const commit = await archiveCommit(destination);
                const want = which === "base" ? expected.base : expected.candidate;
                if (commit !== want) throw new Error("Scan tree is not the verified candidate");
              },
            });
            return {
              adapter,
              config: {
                approvedProjects: [repair.sonar.project],
                productProjects: [PRODUCT_PROJECT],
              },
              selected: scanned,
              token: options.token,
              request: dependencies.request,
            };
          })()
        : undefined;
    return createLiveServices({
      runId: options.runId,
      stateDir: join(stateRoot, "sandbox"),
      caseFiles: (item) => filesOf(casesDir, item.caseId),
      cases,
      diffs,
      mirror,
      scanner,
      tmpDir: dependencies.tmpDir,
      docker: dependencies.docker,
    });
  };

  return runLiveVerified(
    {
      runId: options.runId,
      caseIds: options.caseIds,
      reserveIds: options.reserveIds,
      targetMs: options.targetMs,
      resume: options.resume,
      stopAfter: options.stopAfter,
      signal: options.signal,
      investigationPolicy: options.investigationPolicy,
      driver,
      createServices,
      repairPaths,
      withoutRepair: queued.filter((caseId) => !Object.hasOwn(cases, caseId)),
      settingsDigest: settingsDigest(options, cases),
    },
    { casesDir, ...dependencies.environment },
  );
}
