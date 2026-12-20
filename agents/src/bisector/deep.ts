// Deep investigation: after the ordinary bisection and boundary confirmation, spend a bounded
// number of extra probes across the whole interval. Everything here is a pure function of the saved
// observations, so a restart picks up exactly where the last run stopped and never repeats a probe.

import type { DeepPolicy, HistoryCoverage } from "../../../contracts/index.js";
import { InvestigationStopped, type Ledger, type Observation } from "../investigator/ledger.js";

export type Stopped = HistoryCoverage["stopped"];
export type Limits = Pick<DeepPolicy, "maxRevisions" | "budgetMs">;
/** `error`: only timeouts or crashes. `skip`: the commit could not be built or judged. */
export type State = "good" | "bad" | "skip" | "error" | "flaky" | undefined;

const MAX_GAPS = 20;

export function stateOf(observations: readonly Observation[]): State {
  if (observations.length === 0) return undefined;
  const judged = new Set(observations.map((o) => o.result).filter((r) => r !== "skip"));
  if (judged.size > 1) return "flaky";
  const [only] = judged;
  if (only !== undefined) return only;
  return observations.every((o) => o.kind === "timed_out" || o.kind === "crashed")
    ? "error"
    : "skip";
}

export function timeline(commits: readonly string[], ledger: Pick<Ledger, "of">): State[] {
  return commits.map((commit) => stateOf(ledger.of(commit)));
}

const decisive = (state: State) => state === "good" || state === "bad";

/** Result changes between consecutive judged commits, oldest first. Indexes into `commits`. */
export function changes(states: readonly State[]) {
  const found: { from: number; to: number; direction: "break" | "fix" }[] = [];
  let last = -1;
  for (const [index, state] of states.entries()) {
    if (!decisive(state)) continue;
    if (last >= 0 && states[last] !== state)
      found.push({ from: last, to: index, direction: state === "bad" ? "break" : "fix" });
    last = index;
  }
  return found;
}

interface Gap {
  /** Indexes of the observed commits on either side. */
  before: number;
  after: number;
  untested: number;
  /** Judged commits on both sides disagree, so the change is somewhere in here. */
  transition: boolean;
}

function gapsOf(states: readonly State[]): Gap[] {
  const observed = states.flatMap((state, index) => (state === undefined ? [] : [index]));
  // Nearest judged result at or before, and at or after, each observed commit.
  const prior: State[] = [];
  let seen: State;
  for (const index of observed) {
    if (decisive(states[index])) seen = states[index];
    prior.push(seen);
  }
  const next: State[] = [];
  seen = undefined;
  for (let k = observed.length - 1; k >= 0; k--) {
    if (decisive(states[observed[k]])) seen = states[observed[k]];
    next[k] = seen;
  }
  const gaps: Gap[] = [];
  for (let k = 0; k + 1 < observed.length; k++) {
    const untested = observed[k + 1] - observed[k] - 1;
    if (untested > 0)
      gaps.push({
        before: observed[k],
        after: observed[k + 1],
        untested,
        transition: prior[k] !== next[k + 1],
      });
  }
  return gaps;
}

/**
 * The next commit to probe, or undefined when every commit has been tried. A gap between judged
 * commits that disagree is refined first, then the largest unexplored gap. The middle of a gap is
 * probed, which also moves a transition towards two adjacent commits.
 */
export function nextProbe(
  commits: readonly string[],
  states: readonly State[],
): string | undefined {
  let best: Gap | undefined;
  for (const gap of gapsOf(states)) {
    if (
      !best ||
      (gap.transition && !best.transition) ||
      (gap.transition === best.transition && gap.untested > best.untested)
    )
      best = gap;
  }
  return best && commits[Math.floor((best.before + best.after) / 2)];
}

/** Probes until nothing is left, or a limit throws `InvestigationStopped` from the ledger. */
export async function explore(commits: readonly string[], ledger: Ledger): Promise<void> {
  for (;;) {
    const commit = nextProbe(commits, timeline(commits, ledger));
    if (commit === undefined) return;
    await ledger.observe(commit, 1);
  }
}

/** Why probing ended. Cancellation and real errors are not limits and propagate. */
export function stoppedBy(error: unknown): Stopped {
  if (!(error instanceof InvestigationStopped) || error.why !== "deadline") throw error;
  return error.limit === "budget"
    ? "time_budget"
    : error.limit === "revisions"
      ? "revision_cap"
      : "case_deadline";
}

export function coverage(
  commits: readonly string[],
  ledger: Pick<Ledger, "of">,
  limits: Limits,
  stopped: Stopped,
): HistoryCoverage {
  const states = timeline(commits, ledger);
  const count = (wanted: State) => states.filter((state) => state === wanted).length;
  const untested = count(undefined);
  const skipped = count("skip");
  const errored = count("error");
  const flaky = count("flaky");
  const gaps = gapsOf(states);
  return {
    mode: "deep",
    maxRevisions: limits.maxRevisions,
    budgetMs: limits.budgetMs,
    stopped,
    revisions: commits.length,
    tested: commits.length - untested,
    good: count("good"),
    bad: count("bad"),
    skipped: skipped + flaky,
    errored,
    untested,
    // A cap or a budget never makes a partial search exhaustive.
    exhaustive: untested === 0 && skipped === 0 && errored === 0 && flaky === 0,
    transitions: changes(states).map(({ from, to, direction }) => ({
      from: commits[from],
      to: commits[to],
      direction,
      between: to - from - 1,
      adjacent: to - from === 1,
    })),
    gaps: gaps
      .map((gap, order) => ({ gap, order }))
      .sort((a, b) => b.gap.untested - a.gap.untested || a.order - b.order)
      .slice(0, MAX_GAPS)
      .map(({ gap }) => ({
        after: commits[gap.before],
        before: commits[gap.after],
        untested: gap.untested,
      })),
    gapCount: gaps.length,
  };
}
