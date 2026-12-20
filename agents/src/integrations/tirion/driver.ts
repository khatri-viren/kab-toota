/**
 * Opt-in `RepairDriver` factory around the headless Tirion client (PLAN.md §11, §13).
 *
 * Opt-in only: the explicit `live --repair` CLI flags or code; no environment variable or default
 * reaches it. It never builds a
 * sample or fixture driver. Each call runs the existing client exactly once (one model request,
 * tools denied) inside a caller-supplied, trusted, isolated and EMPTY directory. It never retries;
 * `generateRepair` owns the single plan-allowed retry and decides it from the settled cost.
 *
 * Cost: `actualMicros` is the exact integer the injected `accounting` function proves from the
 * client's usage block. When it proves nothing (missing usage, failures, malformed or throwing
 * accounting) the result is `null` and the reservation stays outstanding, unless the caller opted in
 * to `estimateMicros`: then every call that reached the client settles at that fixed estimate,
 * marked `estimated: true`. Zero is never inferred.
 */
import { createHash } from "node:crypto";
import { readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { BudgetError, type BudgetLimits, emptyBudget, reserve } from "../../runtime/budget.js";
import { fixtureDriver } from "../../runtime/fixtures.js";
import type { RepairDriver } from "../../runtime/repair.js";
import {
  isLiveModel,
  MAX_TIMEOUT_SECONDS,
  runTirion,
  type SampleProfile,
  sampleModels,
  type TirionFailure,
  type TirionFailureKind,
  type TirionOptions,
  type TirionRequest,
  type TirionResult,
} from "./index.js";

export const DEFAULT_DRIVER_TIMEOUT_SECONDS = 60;

/** Client seam. Defaults to the real `runTirion`; tests inject an offline fake. */
export type TirionClient = (req: TirionRequest, options?: TirionOptions) => Promise<TirionResult>;

/** What the accounting function is told about the call whose usage it is verifying. */
export interface UsageContext {
  readonly profile: SampleProfile;
  readonly model: string;
}

/**
 * Trusted, injected accounting. Receives the untrusted usage block from the client's successful
 * result and returns the VERIFIED integer micro-dollar cost, or `null` when it cannot prove one.
 * Never derive it from model text. A subscription estimate is not proof of a charge: return null.
 */
export type UsageAccounting = (
  usage: unknown,
  context: UsageContext,
) => number | null | Promise<number | null>;

export interface TirionDriverOptions {
  /** Explicit supported profile (`claude-plan` or `chatgpt`). No default. */
  readonly profile: SampleProfile;
  /** Explicit model from `liveModels[profile]`. Default: the profile's sample model. */
  readonly model?: string;
  /** Budget ceilings the workflow enforces with this driver. Copied, not retained. */
  readonly limits: BudgetLimits;
  /** Per-call reservation in micro-dollars (positive integer that fits every limit). */
  readonly maxMicros: number;
  /** Absolute path of an existing, empty directory. Must be isolated and trusted by the caller. */
  readonly workspace: string;
  /** Literal attestation that `workspace` is trusted, isolated and holds no target data. */
  readonly trustedIsolation: true;
  readonly accounting: UsageAccounting;
  /**
   * Explicit opt-in for subscription routes, whose charge cannot be proven: the fixed per-call
   * estimate, in micro-dollars, recorded (and marked as an estimate) when `accounting` proves no
   * charge. A positive integer no larger than `maxMicros`. Without it, such a call stays unresolved
   * and blocks every later paid call.
   */
  readonly estimateMicros?: number;
  /** Integer 1..900; default 60. */
  readonly timeoutSeconds?: number;
  /** Optional stable ID (letters, digits, `.`, `_`, `:`, `-`); never `sample-*` or the fixture ID. */
  readonly id?: string;
  /** Test seam; default `runTirion`. */
  readonly client?: TirionClient;
  /** Forwarded to the client. `extraEnvKeys` is deliberately not offered: no credential passthrough. */
  readonly clientOptions?: Omit<TirionOptions, "extraEnvKeys">;
}

export class TirionDriverError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "TirionDriverError";
  }
}

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function reject(message: string, cause?: unknown): never {
  throw new TirionDriverError(message, cause === undefined ? undefined : { cause });
}

function checkId(id: string): void {
  if (
    typeof id !== "string" ||
    !ID_PATTERN.test(id) ||
    id === fixtureDriver.id ||
    id.toLowerCase().startsWith("sample-")
  ) {
    reject("driver id is invalid, or is a sample or fixture id");
  }
}

/** Reuse the ledger's own validation so the reservation is guaranteed to be accepted when idle. */
function checkBudget(limits: BudgetLimits, maxMicros: number): BudgetLimits {
  try {
    reserve(emptyBudget(), limits, {
      callId: createHash("sha256").update("tirion-driver-check").digest("hex"),
      caseId: createHash("sha256").update("tirion-driver-case").digest("hex"),
      provider: "tirion",
      maxMicros,
    });
  } catch (error) {
    if (error instanceof BudgetError) {
      return reject(`limits or maxMicros are not usable: ${error.code}`, error);
    }
    throw error;
  }
  return {
    runMicros: limits.runMicros,
    caseMicros: limits.caseMicros,
    providerMicros: { tirion: limits.providerMicros.tirion, omega: limits.providerMicros.omega },
    backupMicros: limits.backupMicros,
  };
}

/** Returns a reason when `dir` is not an existing, empty directory. */
async function workspaceProblem(dir: string): Promise<{ cwd: string } | { problem: string }> {
  try {
    const cwd = await realpath(dir);
    if (!(await stat(cwd)).isDirectory()) return { problem: "workspace is not a directory" };
    if ((await readdir(cwd)).length > 0) return { problem: "workspace is not empty" };
    return { cwd };
  } catch {
    return { problem: "workspace does not exist" };
  }
}

function failure(kind: TirionFailureKind, message: string): TirionFailure {
  return {
    ok: false,
    kind,
    retryable: false,
    message,
    exitCode: null,
    signal: null,
    durationMs: 0,
  };
}

/** Verified whole micro-dollars, or null. Never throws, never rounds, never returns a guess. */
async function account(
  accounting: UsageAccounting,
  usage: unknown,
  context: UsageContext,
): Promise<number | null> {
  try {
    const value = await accounting(usage, context);
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

export function createTirionRepairDriver(options: TirionDriverOptions): RepairDriver {
  if (typeof options !== "object" || options === null) reject("options are required");
  const { profile, workspace, accounting } = options;
  if (typeof profile !== "string" || !Object.hasOwn(sampleModels, profile)) {
    reject("an explicit supported profile is required");
  }
  if (options.trustedIsolation !== true) reject("trustedIsolation: true is required");
  if (typeof workspace !== "string" || !isAbsolute(workspace) || workspace.includes("\0")) {
    reject("workspace must be an absolute path");
  }
  if (typeof accounting !== "function") reject("an accounting function is required");
  const timeoutSeconds = options.timeoutSeconds ?? DEFAULT_DRIVER_TIMEOUT_SECONDS;
  if (
    !Number.isInteger(timeoutSeconds) ||
    timeoutSeconds < 1 ||
    timeoutSeconds > MAX_TIMEOUT_SECONDS
  ) {
    reject(`timeoutSeconds must be an integer from 1 to ${MAX_TIMEOUT_SECONDS}`);
  }
  if (options.client !== undefined && typeof options.client !== "function") {
    reject("client must be a function");
  }
  if (options.model !== undefined && !isLiveModel(profile, options.model)) {
    reject("model is not allowed for this profile");
  }
  const model = options.model ?? sampleModels[profile];
  const id = options.id ?? `tirion-${profile}-${model}-v1`;
  checkId(id);
  const limits = checkBudget(options.limits, options.maxMicros);
  const { estimateMicros } = options;
  if (
    estimateMicros !== undefined &&
    (!Number.isSafeInteger(estimateMicros) ||
      estimateMicros <= 0 ||
      estimateMicros > options.maxMicros)
  ) {
    reject("estimateMicros must be a positive integer no larger than maxMicros");
  }
  const client: TirionClient = options.client ?? runTirion;
  const clientOptions = options.clientOptions;
  const context: UsageContext = { profile, model };
  let busy = false;

  return {
    id,
    limits,
    maxMicros: options.maxMicros,
    async invoke(prompt, signal) {
      // Refuse overlap: the ledger allows one outstanding call, and the workspace is shared.
      if (busy) {
        return {
          result: failure("invalid_request", "a call is already running"),
          actualMicros: null,
        };
      }
      busy = true;
      try {
        const before = await workspaceProblem(workspace);
        if ("problem" in before) {
          return { result: failure("invalid_request", before.problem), actualMicros: null };
        }
        let result: TirionResult;
        try {
          // Exactly one client call. Never retried here.
          result = await client(
            {
              cwd: before.cwd,
              prompt,
              signal,
              timeoutSeconds,
              profile,
              ...(options.model === undefined ? {} : { model }),
            },
            clientOptions,
          );
        } catch {
          result = failure("spawn_error", "tirion client failed");
        }
        // Only a successful result carries a usage block; failures stay unknown.
        const proven =
          result.ok && result.usage !== undefined
            ? await account(accounting, result.usage, context)
            : null;
        if (result.ok) {
          const after = await workspaceProblem(workspace);
          if ("problem" in after) {
            // The ask-mode run must leave the workspace untouched; distrust any answer otherwise.
            result = failure("invalid_output", "workspace changed during the call");
          }
        }
        // The client ran, so the call may have used quota: record the opted-in estimate.
        if (proven === null && estimateMicros !== undefined) {
          return { result, actualMicros: estimateMicros, estimated: true };
        }
        return { result, actualMicros: proven };
      } finally {
        busy = false;
      }
    },
  };
}
