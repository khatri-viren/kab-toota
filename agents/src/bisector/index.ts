// Bisector: Git chooses the commits, the ledger says what happened, and this module decides how
// much the evidence supports. An exact culprit needs repeated proof on both sides of the boundary
// and no sign that the failure comes and goes. Anything less is reported as a set of candidates.

import {
  type DeepPolicy,
  InvestigationResult,
  type RegressionCase,
} from "../../../contracts/index.js";
import type { BisectSession, History } from "../git/types.js";
import { checkEndpoints, ENDPOINT_TRIALS } from "../investigator/index.js";
import { InvestigationStopped, type Ledger } from "../investigator/ledger.js";
import { changes, coverage, explore, type Stopped, stoppedBy, timeline } from "./deep.js";

/** Later commits re-tested after a culprit is found, to catch a failure that comes and goes. */
export const LATER_CHECKS = 2;

/** `reason` explains the verdict. The v1 contract has no field for it. */
export interface Investigation {
  result: InvestigationResult;
  reason: string;
}

export interface BisectInput {
  runId: string;
  manifest: RegressionCase;
  history: History;
  ledger: Ledger;
  /** Deep investigation. The ledger must have been given the same limits. Absent means fast. */
  deep?: Pick<DeepPolicy, "maxRevisions" | "budgetMs">;
}

type Conclusion = Pick<InvestigationResult, "verdict" | "culprit" | "parent" | "candidates"> & {
  reason: string;
  /** Deep only; absent when probing never started. */
  stopped?: Stopped;
};

export async function bisect(input: BisectInput): Promise<Investigation> {
  const { runId, manifest, ledger, deep } = input;
  const { reason, stopped, ...conclusion } = await conclude(input);
  const observations = ledger.all;
  return {
    reason,
    result: InvestigationResult.parse({
      schemaVersion: 1,
      runId,
      caseId: manifest.caseId,
      good: manifest.good,
      bad: manifest.bad,
      ...conclusion,
      probes: observations.map(({ commit, result, trial, reason }) => ({
        commit,
        result,
        reason: trial === 1 ? reason : `${reason} (run ${trial})`,
      })),
      // Summed from saved observations, so it survives restarts and excludes downtime.
      durationMs: observations.reduce((total, o) => total + o.durationMs, 0),
      evidenceRefs: [...new Set(observations.flatMap((o) => o.evidenceRefs))],
      ...(deep
        ? { history: coverage(input.history.commits, ledger, deep, stopped ?? "not_run") }
        : {}),
    }),
  };
}

async function conclude(input: BisectInput): Promise<Conclusion> {
  const { manifest, history, ledger, deep } = input;
  let session: BisectSession | undefined;
  try {
    const endpoints = await checkEndpoints(ledger, manifest);
    if (!endpoints.reproducible) return unresolved(endpoints.verdict, endpoints.reason);

    session = await history.bisect(ledger.bisectLog ?? undefined);
    await reconcile(session, ledger);
    for (;;) {
      const step = await session.next();
      if (step.state === "ambiguous") {
        const base = unresolved(
          "ambiguous",
          "Commits next to the boundary could not be tested",
          step.candidates,
        );
        return deep ? await deepen(input, base) : base;
      }
      if (step.state === "found") return await confirm(step.culprit, input);
      // The result is saved before Git advances. After a crash in between, `observe` returns the
      // saved result and only the missing decision is applied.
      const { result } = await ledger.observe(step.commit, 1);
      await session.mark(step.commit, result);
      ledger.saveBisectLog(await session.log());
    }
  } catch (error) {
    if (!(error instanceof InvestigationStopped) || error.why !== "deadline") throw error;
    const what = {
      case: "The case ran out of time",
      budget: "The deep investigation time budget ran out",
      revisions: "The deep investigation revision cap was reached",
    }[error.limit];
    const stopped = deep ? { stopped: stoppedBy(error) } : {};
    return session
      ? {
          ...unresolved(
            "ambiguous",
            `${what} before the result was confirmed`,
            await session.candidates(),
          ),
          ...stopped,
        }
      : { ...unresolved("untestable", `${what} before both endpoints were checked`), ...stopped };
  }
}

/** Every decision Git replayed must be backed by a saved observation. */
async function reconcile(session: BisectSession, ledger: Ledger): Promise<void> {
  for (const { commit, result } of await session.decisions()) {
    const observed = ledger.of(commit).find((o) => o.trial === 1);
    if (observed?.result !== result)
      throw new Error(`Saved bisect log and probe ledger disagree about ${commit}`);
  }
}

async function confirm(culprit: string, input: BisectInput): Promise<Conclusion> {
  const { history, ledger } = input;
  const { commits } = history;
  const index = commits.indexOf(culprit);
  if (index < 1) throw new Error("Git returned a culprit outside the case interval");
  const parent = commits[index - 1];

  for (const [commit, expected] of [
    [culprit, "bad"],
    [parent, "good"],
  ] as const) {
    for (let trial = 1; trial <= ENDPOINT_TRIALS; trial++) {
      const { result, reason } = await ledger.observe(commit, trial);
      if (result !== expected)
        return unresolved(
          "flaky",
          `Repeating the test on ${commit.slice(0, 12)} gave a different result: ${reason}`,
        );
    }
  }

  if (input.deep)
    return await deepen(input, {
      verdict: "identified",
      culprit,
      parent,
      candidates: [culprit],
      reason: "The commit fails and its parent passes, each confirmed twice",
    });

  const untested = commits.slice(index + 1).filter((commit) => ledger.of(commit).length === 0);
  for (const commit of spread(untested, LATER_CHECKS)) await ledger.observe(commit, 1);

  const candidates = transitions(commits, ledger);
  if (candidates.length > 1)
    return unresolved(
      "ambiguous",
      "The failure disappears and returns in this interval. Use a narrower one.",
      candidates,
    );
  return {
    verdict: "identified",
    culprit,
    parent,
    candidates: [culprit],
    reason: "The commit fails and its parent passes, each confirmed twice",
  };
}

/**
 * Probes across both sides of the boundary until the interval is covered or a limit is reached,
 * then judges the whole history. One break with no fix is the only thing that keeps the culprit
 * identified. Anything else blocks repair, and untested gaps are reported, never assumed good.
 */
async function deepen(input: BisectInput, base: Conclusion): Promise<Conclusion> {
  const { history, ledger, deep } = input;
  if (!deep) return base;
  const { commits } = history;
  let stopped: Stopped = "completed";
  try {
    await explore(commits, ledger);
  } catch (error) {
    stopped = stoppedBy(error);
  }

  const states = timeline(commits, ledger);
  const flaky = commits.filter((_, i) => states[i] === "flaky");
  if (flaky.length > 0)
    return {
      ...unresolved("flaky", `Repeated runs of ${flaky[0].slice(0, 12)} gave different results`),
      stopped,
    };

  const moves = changes(states);
  const breaks = moves.filter((move) => move.direction === "break");
  if (breaks.length > 1 || breaks.length < moves.length) {
    const inside = new Set(breaks.flatMap(({ from, to }) => commits.slice(from + 1, to + 1)));
    return {
      ...unresolved(
        "ambiguous",
        `The failure disappears and returns in this history (${moves.length} changes of result). Use a narrower interval.`,
        commits.filter((commit) => inside.has(commit)),
      ),
      stopped,
    };
  }

  const { tested, revisions, exhaustive } = coverage(commits, ledger, deep, stopped);
  const limit = {
    completed: "",
    revision_cap: "; probing stopped at the revision cap",
    time_budget: "; probing stopped at the time budget",
    case_deadline: "; probing stopped at the case deadline",
    not_run: "",
  }[stopped];
  const scope = exhaustive
    ? "every revision was judged"
    : `${tested} of ${revisions} revisions were tested, so the history is not fully covered${limit}`;
  return { ...base, stopped, reason: `${base.reason}; ${scope}` };
}

/** Up to `count` distinct items, evenly spaced. */
function spread<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) return [...items];
  return Array.from(
    { length: count },
    (_, i) => items[Math.floor(((i + 1) * items.length) / (count + 1))],
  );
}

/** Commits that could have turned a pass into the expected failure, given every observation. */
export function transitions(commits: readonly string[], ledger: Pick<Ledger, "of">): string[] {
  const candidates: string[] = [];
  let lastGood = -1;
  for (const [index, commit] of commits.entries()) {
    const result = ledger.of(commit)[0]?.result;
    if (result === "good") lastGood = index;
    if (result === "bad" && lastGood >= 0) {
      candidates.push(...commits.slice(lastGood + 1, index + 1));
      lastGood = -1;
    }
  }
  return candidates;
}

function unresolved(
  verdict: "ambiguous" | "flaky" | "invalid" | "untestable",
  reason: string,
  candidates: string[] = [],
): Conclusion {
  return { verdict, reason, culprit: null, parent: null, candidates };
}
