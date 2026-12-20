// Offline: real manifests, Git history, journal, engine, bisector, queue and Scribe. Only the
// sandbox is scripted, so no target command runs. Diagnosis-only `runLive`, with a few probes
// that prove no driver or verifier exists in this mode.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MorningReport, type RegressionCase, RunEvent } from "../../contracts/index.js";
import type { SourceWriter } from "../src/investigator/engine.js";
import { investigationWorkers, type LiveEnvironment, runLive } from "../src/runtime/live.js";
import { FakeExecutor, manifestFor, type Outcome } from "./support/investigation.js";
import { createRepository } from "./support/repository.js";

const runId = "live-run";
let root: string;
let casesDir: string;
let stateDir: string;
const manifests = new Map<string, RegressionCase>();
const mirrors = new Map<string, string>();
const commitsOf = new Map<string, string[]>();
const byCommit = new Map<string, Outcome>();
const flaky = new Set<string>();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kab-live-"));
  casesDir = join(root, "cases");
  stateDir = join(root, "runtime");
  mkdirSync(casesDir);
  manifests.clear();
  mirrors.clear();
  commitsOf.clear();
  byCommit.clear();
  flaky.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

function bareClone(source: string, destination: string) {
  execFileSync("git", ["clone", "--bare", "--quiet", source, destination], {
    env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });
}

/** A linear repository with one scripted outcome per commit, mirrored as a bare repository. */
function addCase(caseId: string, outcomes: Outcome[]) {
  const source = join(root, "source", caseId);
  const commits = createRepository(
    source,
    outcomes.map((_, i) => ({ "src/calc.js": `export const calc = () => ${i}; // ${caseId}\n` })),
  );
  const mirror = join(root, "mirrors", `${caseId}.git`);
  bareClone(source, mirror);
  const manifest = { ...manifestFor(commits), caseId, repository: "test-adapter" };
  writeFileSync(join(casesDir, `${caseId}.json`), JSON.stringify(manifest));
  for (const [i, outcome] of outcomes.entries()) byCommit.set(commits[i], outcome);
  manifests.set(caseId, manifest);
  commitsOf.set(caseId, commits);
  mirrors.set(caseId, mirror);
  return { commits, manifest };
}

const outcomes = (length: number, culprit: number, skipped: Record<number, Outcome> = {}) =>
  Array.from({ length }, (_, i): Outcome => skipped[i] ?? (i >= culprit ? "fail" : "pass"));

function newFake() {
  return new FakeExecutor((commit, previous) =>
    flaky.has(commit) && previous > 0 ? "pass" : (byCommit.get(commit) ?? "pass"),
  );
}

function environment(fake: FakeExecutor): LiveEnvironment {
  return {
    casesDir,
    stateDir,
    executionSha: "a".repeat(40),
    workers: investigationWorkers({
      runId,
      stateDir: join(root, "engine"),
      repository: (item) => mirrors.get(item.caseId) as string,
      createExecutor: async (_source: SourceWriter) =>
        Object.assign(fake, { reapOrphans: async () => 0 }),
    }),
  };
}

function live(caseIds: string[], extra: Partial<Parameters<typeof runLive>[0]> = {}) {
  return {
    runId,
    caseIds,
    reserveIds: [],
    targetMs: 0,
    resume: false,
    signal: new AbortController().signal,
    ...extra,
  };
}

function events() {
  return readFileSync(join(stateDir, runId, "events.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => RunEvent.parse(JSON.parse(line)));
}

/** The report minus wall-clock fields. Everything else must match an uninterrupted control. */
function stable(report: MorningReport | undefined) {
  return report?.cases.map((c) => ({ ...c, evidence: { ...c.evidence, investigationMs: 0 } }));
}

describe("diagnosis through the real engine, queue and Scribe", () => {
  it("advances nothing but a proven boundary, and never reaches a model or verifier", async () => {
    const clear = addCase("clear", outcomes(8, 5));
    addCase("blocked", outcomes(8, 5, { 4: "build" }));
    addCase("wrong-endpoint", outcomes(5, 9));
    addCase("untestable", outcomes(5, 3, { 0: "build" }));
    const unstable = addCase("unstable", outcomes(6, 3));
    flaky.add(unstable.manifest.bad);
    const fake = newFake();
    const ids = ["clear", "blocked", "wrong-endpoint", "untestable", "unstable"];

    const report = await runLive(live(ids), environment(fake));

    expect(report).toMatchObject({ synthetic: false, totals: { cases: 5, ready: 0 } });
    expect(report?.cases.map((c) => [c.caseId, c.verdict, c.decision])).toEqual([
      ["clear", "identified", "not_attempted"],
      ["blocked", "ambiguous", "not_attempted"],
      ["wrong-endpoint", "invalid", "not_attempted"],
      ["untestable", "untestable", "not_attempted"],
      ["unstable", "flaky", "not_attempted"],
    ]);
    expect(report?.cases[0].evidence).toMatchObject({
      culprit: clear.commits[5],
      parent: clear.commits[4],
    });
    expect(report?.cases[0]?.evidence?.probes?.length).toBeGreaterThan(4);

    // A rejected endpoint is never bisected: only its two endpoints ever ran.
    for (const caseId of ["wrong-endpoint", "untestable", "unstable"]) {
      const { good, bad } = manifests.get(caseId) as RegressionCase;
      const own = new Set(commitsOf.get(caseId));
      const ran = fake.repros.filter((commit) => own.has(commit));
      // The untestable case never gets past its failing build, so it has no repro at all.
      if (caseId !== "untestable") expect(ran.length).toBeGreaterThan(0);
      expect(ran.every((commit) => commit === good || commit === bad)).toBe(true);
    }
    const stages = new Set(events().map((e) => e.stage));
    expect([...stages].sort()).toEqual(["bisector", "investigator", "run", "scribe"]);
    expect(events().every((e) => !e.synthetic)).toBe(true);
    expect(
      JSON.parse(readFileSync(join(stateDir, runId, "reports", `${runId}.json`), "utf8")),
    ).toEqual(report);
  }, 60_000);

  it("rejects fixture or unknown manifests before any run state exists", async () => {
    const { manifest } = addCase("clear", outcomes(4, 2));
    writeFileSync(
      join(casesDir, "fixture.json"),
      JSON.stringify({ ...manifest, caseId: "fixture", repository: "fixture:sample" }),
    );
    const fake = newFake();
    await expect(runLive(live(["fixture"]), environment(fake))).rejects.toThrow(/Fixture/);
    await expect(runLive(live(["missing"]), environment(fake))).rejects.toThrow(/Invalid case/);
    await expect(
      runLive(live(["clear"], { runId: "../escape" }), environment(fake)),
    ).rejects.toThrow();
    expect(fake.executions).toBe(0);
  });

  it("matches an uninterrupted control after a power cut at every saved boundary", async () => {
    const lengths = [10, 4];
    for (const [index, length] of lengths.entries()) addCase(`case-${index}`, outcomes(length, 2));
    const ids = ["case-0", "case-1"];
    const control = newFake();
    const expected = await runLive(live(ids), environment(control));
    rmSync(stateDir, { recursive: true });
    rmSync(join(root, "engine"), { recursive: true });
    expect(expected?.cases[0].verdict).toBe("identified");

    for (const stopAt of [1, 2, 4, 5, control.repros.length - 1]) {
      const first = newFake();
      const execute = first.execute;
      first.execute = async (job, context) => {
        if (first.repros.length === stopAt && job.operation === "build")
          throw new Error("power cut");
        return execute(job, context);
      };
      await expect(runLive(live(ids), environment(first))).rejects.toThrow("power cut");

      const second = newFake();
      const resumed = await runLive(live(ids, { resume: true }), environment(second));
      expect(resumed?.interruptions).toBe(1);
      expect(stable(resumed)).toEqual(stable(expected));
      // The completed probe is never repeated and the whole sequence equals the control.
      expect([...first.repros, ...second.repros]).toEqual(control.repros);
      rmSync(stateDir, { recursive: true });
      rmSync(join(root, "engine"), { recursive: true });
    }
  }, 120_000);

  it("pauses after a stage, reuses the endpoint runs and reports the original report on repeat", async () => {
    addCase("clear", outcomes(8, 5));
    const fake = newFake();
    const config = environment(fake);
    expect(await runLive(live(["clear"], { stopAfter: "investigator" }), config)).toBeUndefined();
    expect(fake.repros).toHaveLength(4);
    const report = await runLive(live(["clear"], { resume: true }), config);
    expect(report?.cases[0].verdict).toBe("identified");
    expect(report?.interruptions).toBe(1);
    const ran = fake.repros.length;
    expect(await runLive(live(["clear"], { resume: true }), config)).toEqual(report);
    expect(fake.repros).toHaveLength(ran);
    for (const commit of new Set(fake.repros))
      expect(fake.repros.filter((c) => c === commit).length).toBeLessThanOrEqual(2);
  }, 60_000);

  it("keeps the original case deadline across a restart and reports unresolved, never identified", async () => {
    addCase("clear", outcomes(8, 5));
    const fake = newFake();
    const config = environment(fake);
    await runLive(live(["clear"], { stopAfter: "investigator" }), config);
    const before = fake.repros.length;
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 91 * 60_000);
    try {
      const report = await runLive(live(["clear"], { resume: true }), config);
      expect(report?.cases[0]).toMatchObject({ verdict: "ambiguous", decision: "not_attempted" });
      expect(report?.cases[0]?.evidence?.culprit).toBeNull();
      expect(fake.repros).toHaveLength(before);
    } finally {
      clock.mockRestore();
    }
  }, 60_000);

  it("refuses to resume with changed inputs or an existing run", async () => {
    addCase("clear", outcomes(6, 3));
    addCase("other", outcomes(6, 3));
    const fake = newFake();
    const config = environment(fake);
    await runLive(live(["clear"], { stopAfter: "investigator" }), config);
    await expect(runLive(live(["clear"]), config)).rejects.toThrow(/exists/);
    await expect(runLive(live(["clear", "other"], { resume: true }), config)).rejects.toThrow(
      /fingerprint/,
    );
    await expect(
      runLive(live(["clear"], { resume: true }), { ...config, executionSha: "b".repeat(40) }),
    ).rejects.toThrow(/fingerprint/);
    await expect(
      runLive(live(["clear"], { runId: "never-ran", resume: true }), config),
    ).rejects.toThrow(/No checkpoint/);
  }, 60_000);

  it("stops on cancellation without recording a verdict", async () => {
    addCase("clear", outcomes(6, 3));
    const controller = new AbortController();
    controller.abort();
    await expect(
      runLive(live(["clear"], { signal: controller.signal }), environment(newFake())),
    ).rejects.toThrow();
    const report = await runLive(live(["clear"], { resume: true }), environment(newFake()));
    expect(report?.cases[0].verdict).toBe("identified");
  }, 60_000);
});
