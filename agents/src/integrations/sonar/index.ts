import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { id, VerificationResult } from "../../../../contracts/index.js";

const scan = VerificationResult.shape.scan.unwrap();
export const target = scan.pick({ base: true, candidate: true, patchDigest: true }).extend({
  project: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,399}$/),
});
export type Target = z.infer<typeof target>;
// Supplied by the trusted scanner, never inferred from the latest project analysis.
export const receipt = target.extend({ taskId: id });
export type Receipt = z.infer<typeof receipt>;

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
