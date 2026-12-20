// Investigator: does the repro pass at the good commit and fail, for the expected reason, at the
// bad one? Both are tested twice from scratch, and nothing is bisected unless all four runs agree.

import type { RegressionCase } from "../../../contracts/index.js";
import type { Ledger, Observation } from "./ledger.js";

export const ENDPOINT_TRIALS = 2;

export type EndpointCheck =
  | { reproducible: true }
  | { reproducible: false; verdict: "flaky" | "invalid" | "untestable"; reason: string };

export async function checkEndpoints(
  ledger: Ledger,
  manifest: Pick<RegressionCase, "good" | "bad">,
): Promise<EndpointCheck> {
  for (const [name, commit, expected] of [
    ["good", manifest.good, "good"],
    ["bad", manifest.bad, "bad"],
  ] as const) {
    const runs: Observation[] = [];
    for (let trial = 1; trial <= ENDPOINT_TRIALS; trial++)
      runs.push(await ledger.observe(commit, trial));
    const [first] = runs;
    // Only usable results can contradict each other. A timeout or other skip says the commit could
    // not be judged, not that the failure comes and goes.
    const judged = new Set(runs.map((run) => run.result).filter((result) => result !== "skip"));
    if (judged.size > 1)
      return stop("flaky", `The known-${name} commit gave different results: ${describe(runs)}`);
    if (runs.every((run) => run.result === expected)) continue;
    if (judged.size === 1 && !runs.some((run) => run.result === "skip"))
      return stop("invalid", `The known-${name} commit is ${first.result}: ${first.reason}`);
    // Anything short of two matching results cannot confirm the endpoint.
    return stop(
      runs.every((run) => run.kind === "unrelated_failure") ? "invalid" : "untestable",
      `The known-${name} commit could not be judged: ${describe(runs)}`,
    );
  }
  return { reproducible: true };
}

function describe(runs: readonly Observation[]): string {
  return runs.map((run) => run.reason).join("; ");
}

function stop(verdict: "flaky" | "invalid" | "untestable", reason: string): EndpointCheck {
  return { reproducible: false, verdict, reason };
}
