// Real Git history, bisect, journal and Omega workflow. Only the sandbox is replaced: it reads the
// archived tree it is given instead of running it, so no target command touches this machine.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import type { RegressionCase } from "../../contracts/index.js";
import type { Executor } from "../src/execution/types.js";
import { createEngine, type SourceWriter } from "../src/investigator/engine.js";
import { fixtureWorkers } from "../src/runtime/fixtures.js";
import { runDemo } from "../src/runtime/workflow.js";
import { FakeExecutor, manifestFor, type Outcome } from "./support/investigation.js";
import { createRepository } from "./support/repository.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kab-engine-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const markers: [string, Outcome][] = [
  ["MARK-fail", "fail"],
  ["MARK-build", "build"],
  ["MARK-unrelated", "unrelated"],
  ["MARK-cancel", "cancel"],
];

/** One commit per outcome. The tree itself carries the outcome, so archives are tested too. */
function project(outcomes: Outcome[]) {
  const dir = join(root, "repo");
  const commits = createRepository(
    dir,
    outcomes.map((outcome, i) => ({ "calc.js": `// ${i}\nMARK-${outcome}\n` })),
  );
  return { dir, commits, manifest: manifestFor(commits) };
}

function engineFor(dir: string, stateDir = join(root, "state"), signal?: AbortSignal) {
  const seen = new Map<string, Outcome>();
  const fake = new FakeExecutor((commit) => seen.get(commit) ?? "pass");
  const reaped: string[] = [];
  const createExecutor = async (source: SourceWriter): Promise<Executor> => {
    const execute = fake.execute;
    fake.execute = async (job, context) => {
      if (job.operation === "build") {
        const tar = join(root, "tree.tar");
        await source(job.manifest, job.commit, tar);
        const tree = readFileSync(tar, "latin1");
        seen.set(job.commit, markers.find(([marker]) => tree.includes(marker))?.[1] ?? "pass");
      }
      return execute(job, context);
    };
    return Object.assign(fake, {
      reapOrphans: async (runId: string) => reaped.push(runId),
    });
  };
  const engine = createEngine({
    runId: "integration",
    stateDir,
    repository: () => dir,
    createExecutor,
    context: (manifest) => ({
      runId: "integration",
      caseId: manifest.caseId,
      deadlineMs: Date.now() + 60_000,
      signal: signal ?? new AbortController().signal,
      progress: () => {},
    }),
  });
  return { engine, fake, reaped };
}

const outcomes = (length: number, culprit: number, skipped: Record<number, Outcome> = {}) =>
  Array.from({ length }, (_, i): Outcome => skipped[i] ?? (i >= culprit ? "fail" : "pass"));

describe("engine", () => {
  it("finds the introducing commit at every position, with far fewer probes than commits", async () => {
    const length = 9;
    for (let culprit = 1; culprit < length; culprit++) {
      const { dir, commits, manifest } = project(outcomes(length, culprit));
      const { engine, fake } = engineFor(dir);
      const { result } = await (await engine).investigate(manifest);
      expect(result).toMatchObject({
        verdict: "identified",
        culprit: commits[culprit],
        parent: commits[culprit - 1],
      });
      // 4 endpoint runs, at most ceil(log2 8) probes, 2 confirmations and 2 later checks.
      expect(fake.repros.length).toBeLessThanOrEqual(4 + 3 + 2 + 2);
      rmSync(dir, { recursive: true });
      rmSync(join(root, "state"), { recursive: true });
    }
  }, 60_000);

  it("keeps broken builds and unrelated failures out of the bad set", async () => {
    const { dir, commits, manifest } = project(outcomes(12, 7, { 5: "unrelated", 6: "build" }));
    const { result } = await (await engineFor(dir).engine).investigate(manifest);
    expect(result).toMatchObject({ verdict: "ambiguous", culprit: null });
    expect(result.candidates).toEqual(commits.slice(5, 8));
    expect(
      result.probes
        .filter((p) => p.result === "skip")
        .map((p) => p.commit)
        .sort(),
    ).toEqual(commits.slice(5, 7).sort());
  });

  it("continues from saved work in a new process and cleans up what the old one left", async () => {
    const { dir, commits, manifest } = project(outcomes(12, 7));
    const reference = engineFor(dir, join(root, "reference"));
    const expected = await (await reference.engine).investigate(manifest);

    for (const stopAfter of [1, 4, 5, 6, 7, reference.fake.repros.length - 1]) {
      const state = join(root, `state-${stopAfter}`);
      const first = engineFor(dir, state);
      const engine = await first.engine;
      const execute = first.fake.execute;
      first.fake.execute = async (job, context) => {
        if (first.fake.repros.length === stopAfter) throw new Error("power cut");
        return execute(job, context);
      };
      await expect(engine.investigate(manifest)).rejects.toThrow("power cut");
      expect(existsSync(join(state, "investigations/integration/fake-case/history.git"))).toBe(
        false,
      );

      const second = engineFor(dir, state);
      const resumed = await (await second.engine).investigate(manifest);
      expect(resumed.reason).toBe(expected.reason);
      expect({ ...resumed.result, durationMs: 0 }).toEqual({ ...expected.result, durationMs: 0 });
      expect(second.reaped).toEqual(["integration"]);
      expect([...first.fake.repros, ...second.fake.repros]).toEqual(reference.fake.repros);
    }
    expect(expected.result.culprit).toBe(commits[7]);
  }, 60_000);

  it("rejects unusable histories without running anything", async () => {
    const { dir, commits, manifest } = project(outcomes(4, 2));
    const { engine, fake } = engineFor(dir);
    for (const change of [
      { good: commits[3], bad: commits[0] },
      { good: "f".repeat(40) },
      { good: manifest.bad },
    ]) {
      const item = {
        ...manifest,
        ...change,
        caseId: `case-${Object.values(change)[0]?.slice(0, 8)}-${Object.keys(change).length}`,
      };
      const { result, reason } = await (await engine).investigate(item);
      expect(result).toMatchObject({ verdict: "invalid", probes: [], candidates: [] });
      expect(reason).not.toBe("");
      expect(await (await engine).investigator(item)).toBe(false);
    }
    expect(fake.executions).toBe(0);
  });

  it("refuses saved state when the case changes", async () => {
    const { dir, manifest } = project(outcomes(4, 2));
    await (await engineFor(dir).engine).investigate(manifest);
    const changed = { ...manifest, failureSignature: "something else" };
    await expect((await engineFor(dir).engine).investigate(changed)).rejects.toThrow(/fingerprint/);
  });

  it("reports cancellation as a stop, not a verdict", async () => {
    const { dir, manifest } = project(outcomes(4, 2));
    const controller = new AbortController();
    controller.abort();
    const { engine } = engineFor(dir, undefined, controller.signal);
    await expect((await engine).investigate(manifest)).rejects.toMatchObject({ why: "cancelled" });
  });
});

describe("through the Omega workflow", () => {
  async function workflow(cases: { outcomes: Outcome[]; caseId: string }[]) {
    const repositories = new Map<string, string>();
    const queue: RegressionCase[] = cases.map(({ outcomes, caseId }) => {
      const { dir, manifest } = project(outcomes);
      const moved = join(root, caseId);
      rmSync(moved, { recursive: true, force: true });
      createRepository(
        moved,
        outcomes.map((outcome, i) => ({ "calc.js": `// ${i}\nMARK-${outcome}\n` })),
      );
      rmSync(dir, { recursive: true });
      repositories.set(caseId, moved);
      return { ...manifest, caseId };
    });
    return { queue, repositories };
  }

  it("hands a proven boundary to the Fixer, and everything else to the Scribe", async () => {
    const { queue, repositories } = await workflow([
      { caseId: "clear", outcomes: outcomes(8, 5) },
      { caseId: "blocked", outcomes: outcomes(8, 5, { 4: "build" }) },
      { caseId: "wrong-endpoint", outcomes: outcomes(5, 9) },
    ]);
    const fakes: FakeExecutor[] = [];
    const engines = new Map(
      queue.map((item) => {
        const { engine, fake } = engineFor(repositories.get(item.caseId) as string);
        fakes.push(fake);
        return [item.caseId, engine];
      }),
    );
    const engineOf = async (item: RegressionCase) => {
      const engine = await engines.get(item.caseId);
      if (!engine) throw new Error("unknown case");
      return engine;
    };
    const fixed: string[] = [];
    const options = {
      stateDir: join(root, "runtime"),
      runId: "integration",
      executionSha: "a".repeat(40),
      queue,
      workers: {
        ...fixtureWorkers("integration"),
        investigator: async (item: RegressionCase) => (await engineOf(item)).investigator(item),
        bisector: async (item: RegressionCase) => (await engineOf(item)).bisector(item),
        fixer: async (result: { caseId: string; bad: string }, attempt: number) => {
          fixed.push(result.caseId);
          return {
            ...synthetic("integration", result.caseId).PatchProposal,
            base: result.bad,
            attempt,
          };
        },
      },
    };
    // Stop between the two stages of the first case: the Bisector must reuse the endpoint runs.
    expect(await runDemo({ ...options, resume: false, stopAfter: "investigator" })).toBeUndefined();
    expect(fakes[0].repros).toHaveLength(4);
    const report = await runDemo({ ...options, resume: true });
    expect(report?.cases.map(({ caseId, verdict }) => [caseId, verdict])).toEqual([
      ["clear", "identified"],
      ["blocked", "ambiguous"],
      ["wrong-endpoint", "invalid"],
    ]);
    expect(fixed).toEqual(["clear"]);
    for (const fake of fakes)
      for (const endpoint of new Set(fake.repros))
        expect(fake.repros.filter((c) => c === endpoint).length).toBeLessThanOrEqual(2);
  }, 60_000);
});
