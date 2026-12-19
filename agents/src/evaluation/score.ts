import { assertFrozen, type FrozenPredictions, type Prediction } from "./freeze.js";
import { AnswerKey, type Label } from "./labels.js";

export type Outcome =
  | "exact"
  | "wrong"
  | "ambiguous_with_answer"
  | "ambiguous_without_answer"
  | "flaky"
  | "invalid"
  | "untestable";

/** Kept as a fraction so small samples stay visible; null when there is nothing to divide by. */
export type Rate = { numerator: number; denominator: number } | null;

export interface CaseRow {
  caseId: string;
  demo: boolean;
  verdict: Prediction["verdict"];
  /** Null when the case has no label. */
  outcome: Outcome | null;
  culprit: string | null;
  introducedBy: string | null;
  repair: Prediction["repair"];
  durationMs: number;
  costMicros: number | null;
}

export interface Summary {
  totalCases: number;
  labeledCases: number;
  unlabeledCaseIds: string[];
  /** Labeled cases only; the counts add up to labeledCases. */
  outcomes: Record<Outcome, number>;
  exactAccuracy: Rate;
  verifiedRepairs: Rate;
  /** Sum of investigation durations, not the wall-clock length of the run. */
  elapsedMs: number;
  /** Null when any case's cost is unknown. */
  costMicros: number | null;
  knownCostMicros: number;
  unknownCostCases: number;
}

export interface Score {
  runId: string;
  executionSha: string;
  predictionsSha256: string;
  headline: Summary;
  demo: Summary;
  cases: CaseRow[];
}

export function score(frozen: FrozenPredictions, labels: readonly Label[]): Score {
  assertFrozen(frozen);
  // Revalidate: a short or uppercase SHA would otherwise silently count as wrong.
  const key = AnswerKey.parse({ schemaVersion: 1, labels });
  const answers = new Map(key.labels.map((label) => [label.caseId, label.introducedBy]));
  const predicted = new Set(frozen.predictions.map(({ caseId }) => caseId));
  for (const caseId of answers.keys()) {
    if (!predicted.has(caseId)) throw new Error(`Label for ${caseId} has no prediction`);
  }
  const cases = frozen.predictions.map((prediction) =>
    toRow(prediction, answers.get(prediction.caseId) ?? null),
  );
  return {
    runId: frozen.runId,
    executionSha: frozen.executionSha,
    predictionsSha256: frozen.sha256,
    headline: summarize(cases.filter((row) => !row.demo)),
    demo: summarize(cases.filter((row) => row.demo)),
    cases,
  };
}

function toRow(prediction: Prediction, introducedBy: string | null): CaseRow {
  const { caseId, demo, verdict, culprit, repair, durationMs, costMicros } = prediction;
  if (introducedBy === prediction.good) {
    throw new Error(`Label for ${caseId} is the known-good commit, which cannot be the answer`);
  }
  const outcome = introducedBy === null ? null : classify(prediction, introducedBy);
  return {
    caseId,
    demo,
    verdict,
    outcome,
    culprit,
    introducedBy,
    repair,
    durationMs,
    costMicros,
  };
}

function classify({ verdict, culprit, candidates }: Prediction, answer: string): Outcome {
  // An identified verdict without a culprit names nothing, so it is wrong.
  if (verdict === "identified") return culprit === answer ? "exact" : "wrong";
  if (verdict === "ambiguous") {
    return candidates.includes(answer) ? "ambiguous_with_answer" : "ambiguous_without_answer";
  }
  return verdict;
}

function summarize(rows: CaseRow[]): Summary {
  const outcomes: Record<Outcome, number> = {
    exact: 0,
    wrong: 0,
    ambiguous_with_answer: 0,
    ambiguous_without_answer: 0,
    flaky: 0,
    invalid: 0,
    untestable: 0,
  };
  for (const { outcome } of rows) if (outcome !== null) outcomes[outcome] += 1;
  const unlabeledCaseIds = rows.filter((row) => row.outcome === null).map((row) => row.caseId);
  const labeledCases = rows.length - unlabeledCaseIds.length;
  const attempted = rows.filter((row) => row.repair !== null && row.repair !== "not_attempted");
  const verified = attempted.filter((row) => row.repair === "ready_for_review");
  const unknownCostCases = rows.filter((row) => row.costMicros === null).length;
  const knownCostMicros = rows.reduce((sum, row) => sum + (row.costMicros ?? 0), 0);
  return {
    totalCases: rows.length,
    labeledCases,
    unlabeledCaseIds,
    outcomes,
    exactAccuracy: rate(outcomes.exact, labeledCases),
    verifiedRepairs: rate(verified.length, attempted.length),
    elapsedMs: rows.reduce((sum, row) => sum + row.durationMs, 0),
    costMicros: unknownCostCases === 0 ? knownCostMicros : null,
    knownCostMicros,
    unknownCostCases,
  };
}

function rate(numerator: number, denominator: number): Rate {
  return denominator === 0 ? null : { numerator, denominator };
}
