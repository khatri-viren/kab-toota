import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import { RunEvent, stages } from "../../contracts/index.js";
import { fixtureWorkers } from "../src/runtime/fixtures.js";
import { type DemoOptions, runDemo } from "../src/runtime/workflow.js";

const runId = "test";
let config: DemoOptions;
let path: string;
beforeEach(() => {
  const stateDir = mkdtempSync(join(tmpdir(), "kab-toota-"));
  config = {
    stateDir,
    runId,
    executionSha: "a".repeat(40),
    queue: [synthetic(runId).RegressionCase],
    resume: false,
    workers: fixtureWorkers(runId),
  };
  path = join(stateDir, runId, "events.jsonl");
});
afterEach(() => rmSync(config.stateDir, { recursive: true, force: true }));
function events() {
  return readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => RunEvent.parse(JSON.parse(line)));
}

it.each(stages)("resumes after %s without duplicating completed work", async (stopAfter) => {
  const spy = vi.spyOn(config.workers, "investigator");
  expect(await runDemo({ ...config, stopAfter })).toBeUndefined();
  writeFileSync(path, "incomplete tail");
  const report = await runDemo({ ...config, resume: true });
  expect(report).toMatchObject({
    synthetic: true,
    interruptions: 1,
    totals: { cases: 1, ready: 0 },
  });
  expect(
    events()
      .filter((e) => e.event === "completed")
      .map((e) => e.stage),
  ).toEqual(stages);
  expect(events().every((e, i) => e.synthetic && e.seq === i + 1)).toBe(true);
  expect(await runDemo({ ...config, resume: true })).toEqual(report);
  expect(spy).toHaveBeenCalledTimes(1);
});
it("uses the same timestamp for the finished event and report end", async () => {
  let now = Date.now();
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now++);
  try {
    const report = await runDemo(config);
    expect(report).toBeDefined();
    expect(events().at(-1)).toMatchObject({
      stage: "run",
      event: "finished",
      at: report?.end,
      elapsedMs: report?.elapsedMs,
    });
  } finally {
    clock.mockRestore();
  }
});

it("blocks an unknown resume, duplicate start or changed inputs", async () => {
  await expect(runDemo({ ...config, resume: true })).rejects.toThrow(/No checkpoint/);
  await runDemo(config);
  await expect(runDemo(config)).rejects.toThrow(/exists/);
  await expect(runDemo({ ...config, resume: true, executionSha: "b".repeat(40) })).rejects.toThrow(
    /fingerprint/,
  );
});
it("skips unsafe repairs, finishes both cases and never reports approval", async () => {
  config.queue.push(synthetic(runId, "other").RegressionCase);
  vi.spyOn(config.workers, "investigator").mockResolvedValueOnce(false);
  vi.spyOn(config.workers, "bisector").mockResolvedValue({
    ...synthetic(runId, "other").InvestigationResult,
    verdict: "ambiguous",
    culprit: null,
  });
  const fix = vi.spyOn(config.workers, "fixer");
  const result = await runDemo(config);
  expect(result?.cases.map((c) => c.verdict)).toEqual(["invalid", "ambiguous"]);
  expect(fix).not.toHaveBeenCalled();
});
it("passes feedback for a second proposal, then stops", async () => {
  const fix = vi.spyOn(config.workers, "fixer");
  config.workers.verifier = async (patch) => ({
    ...synthetic(runId).VerificationResult,
    attempt: patch.attempt,
    decision: "needs_work",
    feedback: "suite failed",
  });
  await runDemo(config);
  expect(fix).toHaveBeenCalledTimes(2);
  expect(fix.mock.calls[1][2]).toBe("suite failed");
});
it("freezes reserve inputs and completes an already selected reserve after the target passes", async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    config.reserve = [
      synthetic(runId, "reserve").RegressionCase,
      synthetic(runId, "unused").RegressionCase,
    ];
    config.targetMs = 60_000;
    const probe = vi.spyOn(config.workers, "bisector");
    probe
      .mockResolvedValueOnce(synthetic(runId).InvestigationResult)
      .mockRejectedValueOnce(new Error("crash"));
    await expect(runDemo(config)).rejects.toThrow("crash");
    clock.mockReturnValue(now + 120_000);
    await expect(runDemo({ ...config, resume: true, reserve: [] })).rejects.toThrow(/fingerprint/);
    const result = await runDemo({ ...config, resume: true });
    expect(result?.cases.map((c) => c.caseId)).toEqual(["synthetic-add", "reserve"]);
    expect(
      events().filter((e) => e.stage === "investigator" && e.event === "completed"),
    ).toHaveLength(2);
  } finally {
    clock.mockRestore();
  }
});

it("does not generate a second patch without feedback", async () => {
  const fix = vi.spyOn(config.workers, "fixer");
  config.workers.verifier = async () => ({
    ...synthetic(runId).VerificationResult,
    decision: "needs_work",
    feedback: null,
  });
  const result = await runDemo(config);
  expect(result?.cases[0].decision).toBe("needs_work");
  expect(fix).toHaveBeenCalledTimes(1);
});

it("honors the original Fixer deadline across a restart", async () => {
  await runDemo({ ...config, stopAfter: "bisector" });
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 91 * 60_000);
  try {
    const report = await runDemo({ ...config, resume: true });
    expect(report?.cases[0].risks).toContain("cancelled_or_expired");
  } finally {
    clock.mockRestore();
  }
});

it("recovers the unfinished operation after a worker throws", async () => {
  const probe = vi.spyOn(config.workers, "bisector");
  vi.spyOn(config.workers, "fixer").mockRejectedValueOnce(new Error("interrupted"));
  await expect(runDemo(config)).rejects.toThrow("interrupted");
  await runDemo({ ...config, resume: true });
  expect(probe).toHaveBeenCalledTimes(1);
});
