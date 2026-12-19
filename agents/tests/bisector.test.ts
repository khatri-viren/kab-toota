import { describe, expect, it } from "vitest";
import { InvestigationResult } from "../../contracts/index.js";
import { bisect } from "../src/bisector/index.js";
import {
  contextFor,
  FakeExecutor,
  ledgerFor,
  MemoryJournal,
  manifestFor,
  memoryHistory,
  type Outcome,
  sha,
} from "./support/investigation.js";

const line = (length: number) => Array.from({ length }, (_, i) => sha(i + 1));

function setup(commits: string[], outcome: (index: number, previous: number) => Outcome) {
  const manifest = manifestFor(commits);
  const executor = new FakeExecutor((commit, previous) =>
    outcome(commits.indexOf(commit), previous),
  );
  const journal = new MemoryJournal();
  const run = (context = contextFor()) =>
    bisect({
      runId: "unit",
      manifest,
      history: memoryHistory(commits),
      ledger: ledgerFor(executor, manifest, journal, context),
    });
  return { executor, journal, run, manifest };
}
const brokenAt =
  (culprit: number, skipped: number[] = []) =>
  (index: number): Outcome =>
    skipped.includes(index) ? "build" : index >= culprit ? "fail" : "pass";

describe("bisect", () => {
  it("finds every possible culprit and proves both sides of the boundary twice", async () => {
    for (const length of [2, 3, 4, 7, 12]) {
      const commits = line(length);
      for (let culprit = 1; culprit < length; culprit++) {
        const { result } = await setup(commits, brokenAt(culprit)).run();
        expect(result).toMatchObject({
          verdict: "identified",
          culprit: commits[culprit],
          parent: commits[culprit - 1],
          candidates: [commits[culprit]],
        });
        const count = (commit: string, wanted: string) =>
          result.probes.filter((p) => p.commit === commit && p.result === wanted).length;
        expect(count(commits[culprit], "bad")).toBe(2);
        expect(count(commits[culprit - 1], "good")).toBe(2);
        expect(InvestigationResult.parse(result)).toEqual(result);
      }
    }
  });

  it("never names a wrong commit, whatever cannot be tested", async () => {
    let seed = 20261219;
    const random = (below: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return Math.floor((seed / 2 ** 31) * below);
    };
    const verdicts = { identified: 0, ambiguous: 0 };
    for (let round = 0; round < 500; round++) {
      const commits = line(3 + random(30));
      const culprit = 1 + random(commits.length - 1);
      const skipped = Array.from({ length: random(commits.length) }, () =>
        random(commits.length),
      ).filter((i) => i > 0 && i < commits.length - 1);
      const { result } = await setup(commits, brokenAt(culprit, skipped)).run();
      // Exact only when both sides of the boundary can be tested, otherwise a set that holds it.
      const provable = !skipped.includes(culprit) && !skipped.includes(culprit - 1);
      expect(result.verdict).toBe(provable ? "identified" : "ambiguous");
      expect(result.culprit).toBe(provable ? commits[culprit] : null);
      expect(result.candidates).toContain(commits[culprit]);
      verdicts[provable ? "identified" : "ambiguous"]++;
    }
    expect(Math.min(...Object.values(verdicts))).toBeGreaterThan(50);
  });

  it("publishes every candidate when commits at the boundary cannot be tested", async () => {
    const commits = line(10);
    const { result } = await setup(commits, brokenAt(6, [4, 5])).run();
    expect(result).toMatchObject({ verdict: "ambiguous", culprit: null, parent: null });
    expect(result.candidates).toEqual(commits.slice(4, 7));
    expect(result.probes.filter((p) => p.result === "skip")).toHaveLength(2);
  });

  it("still identifies the culprit when a skipped commit is away from the boundary", async () => {
    const commits = line(10);
    const { result } = await setup(commits, brokenAt(8, [4])).run();
    expect(result).toMatchObject({ verdict: "identified", culprit: commits[8] });
  });

  it("does not name a culprit when the failure disappears and returns", async () => {
    const commits = line(12);
    // Broken at 3, fixed at 6, broken again at 9. The first probe is 5, so Git only sees 3-5.
    const broken = (i: number): Outcome => ((i >= 3 && i <= 5) || i >= 9 ? "fail" : "pass");
    const { result, reason } = await setup(commits, broken).run();
    expect(result).toMatchObject({ verdict: "ambiguous", culprit: null });
    expect(result.candidates).toContain(commits[3]);
    expect(result.candidates).toContain(commits[9]);
    expect(reason).toMatch(/narrower/);
  });

  it.each([
    ["the culprit passes when repeated", 5, "pass"],
    ["its parent fails when repeated", 4, "fail"],
  ] as const)("reports flaky when %s", async (_name, unstable, second) => {
    const { run } = setup(line(10), (index, previous) =>
      index === unstable && previous > 0 ? second : brokenAt(5)(index),
    );
    expect((await run()).result).toMatchObject({ verdict: "flaky", culprit: null, candidates: [] });
  });

  it("does not bisect without reproducible endpoints", async () => {
    const { run, executor } = setup(line(10), () => "pass");
    expect((await run()).result).toMatchObject({ verdict: "invalid", candidates: [] });
    expect(new Set(executor.repros).size).toBe(2);
  });

  it("gives the same answer without repeating a probe when stopped after any saved step", async () => {
    const commits = line(14);
    const reference = setup(commits, brokenAt(9, [6]));
    const expected = await reference.run();
    const strip = ({ result }: typeof expected) => ({ ...result, durationMs: 0 });
    for (let crash = 1; crash <= reference.journal.commits; crash++) {
      const attempt = setup(commits, brokenAt(9, [6]));
      attempt.journal.crashAfter = crash;
      await expect(attempt.run()).rejects.toThrow("crash");
      expect(strip(await attempt.run())).toEqual(strip(expected));
      expect(attempt.executor.repros).toEqual(reference.executor.repros);
    }
    expect(strip(await reference.run())).toEqual(strip(expected));
  });

  it("refuses a saved log that the ledger does not support", async () => {
    const { run, journal } = setup(line(10), brokenAt(5));
    await run();
    const saved = journal.read();
    const decisions = JSON.parse(saved.bisectLog);
    decisions[0].result = decisions[0].result === "good" ? "bad" : "good";
    journal.commit({ ...saved, bisectLog: JSON.stringify(decisions) });
    await expect(run()).rejects.toThrow(/disagree/);
  });

  it("reports what is left when case time runs out, without naming a culprit", async () => {
    const commits = line(10);
    const { run, executor } = setup(commits, brokenAt(5));
    const execute = executor.execute;
    const context = contextFor();
    executor.execute = async (job, ctx) => {
      const result = await execute(job, ctx);
      if (executor.repros.length === 5) context.deadlineMs = 0;
      return result;
    };
    const { result } = await run(context);
    expect(result).toMatchObject({ verdict: "ambiguous", culprit: null });
    expect(result.candidates).toContain(commits[5]);
    expect(result.candidates.length).toBeLessThan(commits.length - 1);

    const early = setup(commits, brokenAt(5));
    expect((await early.run(contextFor({ deadlineMs: 0 }))).result.verdict).toBe("untestable");
  });

  it("propagates cancellation instead of inventing a verdict", async () => {
    const { run } = setup(line(10), (i) => (i === 0 ? "pass" : i === 9 ? "fail" : "cancel"));
    await expect(run()).rejects.toMatchObject({ why: "cancelled" });
  });
});
