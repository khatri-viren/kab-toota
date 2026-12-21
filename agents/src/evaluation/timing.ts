import { z } from "zod";
import { id } from "../../../contracts/index.js";

/** docs/PLAN.md §14: minimum measured serial work before an overnight launch, excluding reserve. */
export const LAUNCH_THRESHOLD_MINUTES = 420;

export const CaseTiming = z.strictObject({
  caseId: id,
  /** Measured durations of successful complete runs; exclude failures and timeouts. */
  samplesMs: z.array(z.number().positive()).min(1),
  reserve: z.boolean(),
});
export type CaseTiming = z.infer<typeof CaseTiming>;

export interface Projection {
  cases: {
    caseId: string;
    reserve: boolean;
    projectedMinutes: number;
    observedMinMs: number;
    observedMaxMs: number;
  }[];
  projectedMinutes: number;
  reserveMinutes: number;
  meetsThreshold: boolean;
  shortfallMinutes: number;
}

/** Project serial run time from each case's fastest sample. Reserve never counts to the goal. */
export function projectTiming(timings: readonly CaseTiming[]): Projection {
  const parsed = z.array(CaseTiming).parse(timings);
  if (new Set(parsed.map(({ caseId }) => caseId)).size !== parsed.length) {
    throw new Error("Duplicate case in timings; identical reruns do not count as work");
  }
  const cases = parsed.map(({ caseId, samplesMs, reserve }) => {
    const observedMinMs = Math.min(...samplesMs);
    return {
      caseId,
      reserve,
      projectedMinutes: observedMinMs / 60_000,
      observedMinMs,
      observedMaxMs: Math.max(...samplesMs),
    };
  });
  // Sum milliseconds before dividing so rounding cannot move the threshold.
  const minutes = (reserve: boolean) =>
    cases.reduce((sum, item) => sum + (item.reserve === reserve ? item.observedMinMs : 0), 0) /
    60_000;
  const projectedMinutes = minutes(false);
  return {
    cases,
    projectedMinutes,
    reserveMinutes: minutes(true),
    meetsThreshold: projectedMinutes >= LAUNCH_THRESHOLD_MINUTES,
    shortfallMinutes: Math.max(0, LAUNCH_THRESHOLD_MINUTES - projectedMinutes),
  };
}
