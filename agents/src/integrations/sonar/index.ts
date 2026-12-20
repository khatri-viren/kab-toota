import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { id, VerificationResult } from "../../../../contracts/index.js";

const scan = VerificationResult.shape.scan.unwrap();
export const target = scan.pick({ base: true, candidate: true, patchDigest: true }).extend({
  project: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,399}$/),
});
export type Target = z.infer<typeof target>;

/**
 * The only target-scan destination this branch routes to: the dedicated SonarCloud project for
 * the reviewed Mustache case, and the repository whose manifests may be sent there. Selective
 * scanning (`--sonar-case`) refuses any other pairing; no further destination is approved.
 */
export const MUSTACHE_SONAR_PROJECT = "khatri-viren_kab-toota-mustache";
export const MUSTACHE_REPOSITORY = "https://github.com/janl/mustache.js.git";
// Supplied by the trusted scanner, never inferred from the latest project analysis.
export const receipt = target.extend({ taskId: id });
export type Receipt = z.infer<typeof receipt>;

export interface SubmissionContext {
  signal: AbortSignal;
  deadlineMs: number;
}

/** Raised by a trusted adapter only when it is certain nothing reached the scanner. */
export class SubmissionDenied extends Error {
  constructor() {
    super("Target submission denied");
    this.name = "SubmissionDenied";
  }
}

/** A receipt exists for this key but names other bytes. That is evidence of conflict, never of
 * absence, so callers must not treat it as permission to submit. */
export class ReceiptMismatch extends Error {
  constructor() {
    super("Receipt does not match the reviewed target");
    this.name = "ReceiptMismatch";
  }
}

/** Deterministic idempotency key for exactly one reviewed target: the same bytes always map to
 * the same key, so a recovered run can ask the scanner what happened rather than submit again. */
export function submissionKey(expected: Target): string {
  const { project, base, candidate, patchDigest } = target.parse(expected);
  return createHash("sha256")
    .update(JSON.stringify(["kab-toota-target-v1", project, base, candidate, patchDigest]))
    .digest("hex");
}

/** The only external boundary for submission. Implementations are trusted code that hold any
 * credentials; nothing here accepts a token, URL, path or command from the caller. */
export interface TargetScanner {
  /** Read only. Return the receipt previously issued for this key, or null. Never submits. */
  lookup: (expected: Target, key: string, context: SubmissionContext) => Promise<Receipt | null>;
  /** Sends validated candidate bytes exactly once per key. Throw `SubmissionDenied` only when
   * certain no side effect occurred; any other failure is treated as uncertain. */
  submit: (expected: Target, key: string, context: SubmissionContext) => Promise<Receipt>;
}

export interface SubmissionConfig {
  /** Non-product analysis projects the operator explicitly approved for target scans. */
  approvedProjects: readonly string[];
  /** Projects that analyse this repository itself; these must never receive target bytes. */
  productProjects: readonly string[];
}

export interface TargetSubmission {
  lookup: (expected: Target, context: SubmissionContext) => Promise<Receipt | null>;
  submit: (expected: Target, key: string, context: SubmissionContext) => Promise<Receipt>;
}

const placeholder = /^(fixture|demo|sample|synthetic|example)(?![a-z])/i;

function exact(expected: Target, saved: Receipt) {
  return (
    saved.project === expected.project &&
    saved.base === expected.base &&
    saved.candidate === expected.candidate &&
    saved.patchDigest === expected.patchDigest
  );
}

/**
 * Binds a scanner adapter to an explicit approval list. It fails closed at construction when no
 * real, non-product project is approved, and per call when the target is outside the approval,
 * is not a distinct candidate, or a returned receipt differs from the exact reviewed target.
 */
export function createTargetSubmission(
  config: SubmissionConfig,
  scanner: TargetScanner,
): TargetSubmission {
  const project = target.shape.project;
  const approved = new Set(
    z
      .array(project)
      .max(32)
      .parse([...config.approvedProjects]),
  );
  const product = new Set(
    z
      .array(project)
      .min(1)
      .max(32)
      .parse([...config.productProjects]),
  );
  if (
    approved.size === 0 ||
    [...approved].some((name) => product.has(name) || placeholder.test(name)) ||
    typeof scanner?.lookup !== "function" ||
    typeof scanner.submit !== "function"
  )
    throw new Error("No approved target submission configuration");
  function bind(raw: Target) {
    const expected = target.parse(raw);
    if (
      expected.base === expected.candidate ||
      !approved.has(expected.project) ||
      product.has(expected.project)
    )
      throw new SubmissionDenied();
    return expected;
  }
  return {
    async lookup(raw, context) {
      // Outside the approval, or a conflicting receipt, throws: only a genuine null may lead to submit.
      const expected = bind(raw);
      const saved = await scanner.lookup(expected, submissionKey(expected), context);
      if (saved === null) return null;
      const checked = receipt.parse(saved);
      if (!exact(expected, checked)) throw new ReceiptMismatch();
      return checked;
    },
    async submit(raw, key, context) {
      const expected = bind(raw);
      if (key !== submissionKey(expected)) throw new SubmissionDenied();
      context.signal.throwIfAborted();
      if (Date.now() >= context.deadlineMs) throw new SubmissionDenied();
      const checked = receipt.parse(await scanner.submit(expected, key, context));
      if (!exact(expected, checked)) throw new ReceiptMismatch();
      return checked;
    },
  };
}

const taskResponse = z.object({
  task: z.object({
    id,
    componentKey: z.string(),
    type: z.literal("REPORT"),
    status: z.enum(["PENDING", "IN_PROGRESS", "SUCCESS"]),
    analysisId: id.optional(),
  }),
});
const gateResponse = z.object({
  projectStatus: z.object({
    status: z.enum(["OK", "ERROR"]),
    conditions: z.array(z.object({ metricKey: z.string(), status: z.string() })).optional(),
  }),
});
export interface ScanResult {
  scan: NonNullable<VerificationResult["scan"]>;
  failedMetrics: string[];
}

/** Read only. The receipt binds CE task to exact reviewed bytes at submission time;
 * Sonar's gate response alone does not attest to that relationship. */
export async function pollTarget(
  expected: Target,
  saved: Receipt,
  options: { token: string; deadlineMs: number; signal: AbortSignal; request?: typeof fetch },
): Promise<ScanResult | null> {
  const { token, signal, deadlineMs, request = fetch } = options;
  const remaining = deadlineMs - Date.now();
  if (!token.trim() || signal.aborted || !Number.isSafeInteger(remaining) || remaining <= 0)
    return null;
  const stop = AbortSignal.any([signal, AbortSignal.timeout(Math.min(remaining, 600_000))]);
  async function get(path: string) {
    stop.throwIfAborted();
    const response = await request(`https://sonarcloud.io/api/${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: stop,
    });
    if (!response.ok) throw new Error("Analysis unavailable");
    const data: unknown = await response.json();
    stop.throwIfAborted();
    if (Date.now() >= deadlineMs) throw new Error("Analysis expired");
    return data;
  }
  try {
    const binding = target.parse(expected);
    const submitted = receipt.parse(saved);
    if (
      binding.base === binding.candidate ||
      Object.entries(binding).some(([key, value]) => submitted[key as keyof Target] !== value)
    )
      return null;
    while (!stop.aborted) {
      const { task } = taskResponse.parse(await get(`ce/task?id=${submitted.taskId}`));
      if (task.id !== submitted.taskId || task.componentKey !== binding.project) return null;
      if (task.status !== "SUCCESS") {
        await sleep(2000, undefined, { signal: stop });
        continue;
      }
      if (!task.analysisId) return null;
      const { projectStatus } = gateResponse.parse(
        await get(`qualitygates/project_status?analysisId=${task.analysisId}`),
      );
      const errors = projectStatus.conditions?.filter((c) => c.status === "ERROR") ?? [];
      if (projectStatus.status === "OK" && errors.length) return null;
      return {
        scan: {
          ...binding,
          analysisId: task.analysisId,
          gate: projectStatus.status === "OK" ? "pass" : "fail",
        },
        failedMetrics: errors
          .map((c) => c.metricKey)
          .filter((k) => /^new_[a-z_]{1,48}$/.test(k))
          .slice(0, 5),
      };
    }
  } catch {
    // No raw service errors, credentials or response text cross the scanner boundary.
    return null;
  }
  return null;
}
