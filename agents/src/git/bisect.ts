import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type GitResult, lines } from "./command.js";
import {
  type BisectSession,
  type BisectStep,
  type Decision,
  HistoryError,
  type ProbeResult,
} from "./types.js";

export interface BisectTarget {
  dir: string;
  /** First-parent commits from good to bad, oldest first. */
  commits: readonly string[];
  run(args: readonly string[], exitCodes?: readonly number[]): Promise<GitResult>;
}

/** `git bisect` exits with 2 when only skipped commits are left to test. */
const BISECT_EXIT_CODES = [0, 2];

function startLine(commits: readonly string[]): string {
  return `git bisect start '--first-parent' '--no-checkout' '${commits.at(-1)}' '${commits[0]}'`;
}

/** Accepts only a log that a session on these commits could have written. */
export function parseLog(log: string, commits: readonly string[]): Decision[] {
  const invalid = (reason: string) => new HistoryError("invalid_log", `Bisect log: ${reason}`);
  const [start, ...rest] = log
    .replace(/\n$/, "")
    .split("\n")
    .filter((line) => !line.startsWith("#"));
  if (start !== startLine(commits)) throw invalid("not started with the expected endpoints");

  const decisions: Decision[] = [];
  const decided = new Set<string>();
  let good = 0;
  let bad = commits.length - 1;
  for (const line of rest) {
    const match = /^git bisect (good|bad|skip) ([0-9a-f]+)$/.exec(line);
    if (!match) throw invalid("unexpected line");
    const [, result, commit] = match as unknown as [string, ProbeResult, string];
    const index = commits.indexOf(commit);
    if (index < 0) throw invalid("commit is not in this history");
    if (decided.has(commit)) throw invalid("commit is decided twice");
    if (index <= good || index >= bad) throw invalid("commit was already ruled out");
    if (result === "good") good = index;
    if (result === "bad") bad = index;
    decided.add(commit);
    decisions.push({ commit, result });
  }
  return decisions;
}

export async function startBisect(
  target: BisectTarget,
  savedLog: string | undefined,
  assertCurrent: () => void,
): Promise<BisectSession> {
  const { commits, dir } = target;
  const good = commits[0] as string;
  const bad = commits.at(-1) as string;

  const run = (args: readonly string[], exitCodes?: readonly number[]) => {
    assertCurrent();
    return target.run(args, exitCodes);
  };

  const log = async () => (await run(["bisect", "log"])).stdout;
  const decisions = async () => parseLog(await log(), commits);

  const candidates = async () => {
    const args = ["rev-list", "--first-parent", "--reverse", "refs/bisect/bad"];
    return lines((await run([...args, "--not", "--glob=refs/bisect/good-*"])).stdout);
  };

  const next = async (): Promise<BisectStep> => {
    const remaining = await candidates();
    const culprit = remaining.at(-1);
    if (culprit === undefined) throw new HistoryError("git_failed", "Bisect has no candidates");
    if (remaining.length === 1) return { state: "found", culprit };

    const refs = ["for-each-ref", "--format=%(objectname)", "refs/bisect/skip-*"];
    const skipped = new Set(lines((await run(refs)).stdout));
    const open = remaining.slice(0, -1).filter((commit) => !skipped.has(commit));
    if (open.length === 0) return { state: "ambiguous", candidates: remaining };

    const head = await run(["rev-parse", "--verify", "BISECT_HEAD^{commit}"]);
    const commit = head.stdout.trim();
    if (!open.includes(commit)) {
      throw new HistoryError("git_failed", "Git selected a commit that cannot be probed");
    }
    return { state: "probe", commit };
  };

  const bisect = async (args: readonly string[]) => {
    const { code } = await run(["bisect", ...args], BISECT_EXIT_CODES);
    if (code !== 0 && (await next()).state !== "ambiguous") {
      throw new HistoryError("git_failed", `git bisect ${args[0]} exited with ${code}`);
    }
  };

  const mark = async (commit: string, result: ProbeResult) => {
    if (!commits.includes(commit)) {
      throw new HistoryError("missing_commit", `Commit is not in this history: ${commit}`);
    }
    const known = [
      { commit: good, result: "good" },
      { commit: bad, result: "bad" },
      ...(await decisions()),
    ].find((decision) => decision.commit === commit);
    if (known?.result === result) return;
    if (known) throw new Error(`Commit ${commit} is already ${known.result}, not ${result}`);
    // Git would accept these and silently move its bounds outwards.
    if (!(await candidates()).includes(commit)) {
      throw new Error(`Commit ${commit} was already ruled out by earlier decisions`);
    }
    await bisect([result, commit]);
  };

  if (savedLog === undefined) {
    await bisect(["start", "--first-parent", "--no-checkout", bad, good]);
  } else {
    // Git only ever reads a log rebuilt from the parsed decisions, never the untrusted text.
    const saved = parseLog(savedLog, commits);
    const steps = saved.map(({ commit, result }) => `git bisect ${result} ${commit}`);
    const file = join(dir, `replay-${randomUUID()}.log`);
    try {
      await writeFile(file, `${[startLine(commits), ...steps].join("\n")}\n`);
      await bisect(["replay", file]);
    } finally {
      await rm(file, { force: true });
    }
  }
  return { next, candidates, mark, decisions, log };
}
