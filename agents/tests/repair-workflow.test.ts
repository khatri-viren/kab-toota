import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import { fixtureDriver, fixtureWorkers } from "../src/runtime/fixtures.js";
import { sampleDriver } from "../src/runtime/preflight.js";
import type { RepairDriver } from "../src/runtime/repair.js";
import { type DemoOptions, runDemo } from "../src/runtime/workflow.js";

const runId = "repair-test";
const transient = {
  ok: false,
  kind: "transient",
  retryable: true,
  message: "sensitive",
  exitCode: 75,
  signal: null,
  durationMs: 5,
} as const;
let options: DemoOptions;
let driver: RepairDriver;
function snapshot() {
  return JSON.parse(readFileSync(join(options.stateDir, runId, "journal.json"), "utf8")).payload;
}

beforeEach(() => {
  driver = { ...fixtureDriver, invoke: vi.fn(fixtureDriver.invoke) };
  options = {
    stateDir: mkdtempSync(join(tmpdir(), "repair-workflow-")),
    runId,
    executionSha: "a".repeat(40),
    resume: false,
    workers: fixtureWorkers(runId),
    driver,
    queue: [synthetic(runId).RegressionCase],
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(options.stateDir, { recursive: true, force: true });
});

it("reserves before dispatch, persists two digests and reuses the complete proposal without another call", async () => {
  vi.mocked(driver.invoke).mockImplementationOnce(async (prompt, signal) => {
    expect(snapshot().budget.calls).toMatchObject([{ actualMicros: null, reservedMicros: 1 }]);
    return { ...(await fixtureDriver.invoke(prompt, signal)), actualMicros: 1 };
  });
  await runDemo({ ...options, stopAfter: "fixer" });
  const { patch, artifacts } = snapshot();
  expect(patch.status).toBe("proposed");
  for (const part of [patch.test, patch.implementation]) {
    expect(createHash("sha256").update(artifacts[part.ref]).digest("hex")).toBe(part.sha256);
  }
  const result = await runDemo({ ...options, resume: true });
  expect(result?.costMicros).toBe(1);
  expect(driver.invoke).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(snapshot().events)).not.toContain("diff --git");
});

it("blocks resubmission and further calls after a crash during dispatch, but finishes independent work", async () => {
  options.queue.push(synthetic(runId, "other").RegressionCase);
  vi.mocked(driver.invoke).mockRejectedValueOnce(new Error("power loss"));
  await expect(runDemo(options)).rejects.toThrow("power loss");
  const result = await runDemo({ ...options, resume: true });
  expect(result?.costMicros).toBeNull();
  expect(result?.cases.map((c) => c.risks.at(-1))).toEqual([
    "usage_unresolved",
    "usage_unresolved",
  ]);
  expect(driver.invoke).toHaveBeenCalledTimes(1);
});

it("retries one transient failure only after known accounting", async () => {
  vi.mocked(driver.invoke).mockResolvedValue({ result: transient, actualMicros: 0 });
  const result = await runDemo(options);
  expect(driver.invoke).toHaveBeenCalledTimes(2);
  expect(result?.cases[0].risks).toContain("tirion_transient");
  expect(JSON.stringify(snapshot())).not.toContain("sensitive");
});

it("settles unknown usage for two cases at the estimate, marks it unresolved, and calls both", async () => {
  options.queue.push(synthetic(runId, "other").RegressionCase);
  driver.limits = {
    runMicros: 2,
    caseMicros: 2,
    providerMicros: { tirion: 2, omega: 0 },
    backupMicros: 0,
  };
  vi.mocked(driver.invoke).mockImplementation(async (prompt, signal) => ({
    ...(await fixtureDriver.invoke(prompt, signal)),
    actualMicros: 1,
    estimated: true,
  }));
  const result = await runDemo(options);
  expect(driver.invoke).toHaveBeenCalledTimes(2);
  expect(snapshot().budget.calls).toHaveLength(2);
  expect(snapshot().budget.calls).toMatchObject([
    { actualMicros: 1, estimated: true },
    { actualMicros: 1, estimated: true },
  ]);
  expect(result?.costMicros).toBeNull();
  expect(result?.cases.map((item) => item.risks)).toEqual([
    expect.arrayContaining(["usage_unresolved"]),
    expect.arrayContaining(["usage_unresolved"]),
  ]);
  expect(JSON.stringify(snapshot().events)).toContain("usage_unresolved (estimated)");
});

it("marks a provider usage-limit error and makes no further calls, while the run completes", async () => {
  options.queue.push(synthetic(runId, "other").RegressionCase);
  vi.mocked(driver.invoke).mockResolvedValue({
    result: {
      ok: false,
      kind: "usage_limit",
      retryable: false,
      message: "provider usage limit reached",
      exitCode: 0,
      signal: null,
      durationMs: 1,
    },
    actualMicros: 1,
    estimated: true,
  });
  const result = await runDemo(options);
  expect(driver.invoke).toHaveBeenCalledTimes(1);
  expect(result?.cases).toHaveLength(2);
  expect(result?.cases[0]?.risks).toEqual(expect.arrayContaining(["tirion_usage_limit", "usage_unresolved"]));
  expect(result?.cases[1]?.risks).toContain("tirion_usage_limit");
});

it("never retries a disconnect with unknown usage", async () => {
  vi.mocked(driver.invoke).mockResolvedValue({ result: transient, actualMicros: null });
  expect((await runDemo(options))?.costMicros).toBeNull();
  expect(driver.invoke).toHaveBeenCalledTimes(1);
});

it("does not call the provider with a depleted limit or let a changed budget resume", async () => {
  driver.limits = { ...driver.limits, runMicros: 0 };
  const result = await runDemo(options);
  expect(result?.cases[0].risks).toContain("budget_run_limit");
  expect(driver.invoke).not.toHaveBeenCalled();
  await expect(runDemo({ ...options, driver: fixtureDriver, resume: true })).rejects.toThrow(
    /fingerprint/,
  );
});

it("does not forward an invalid proposal to verification or log model text", async () => {
  vi.mocked(driver.invoke).mockResolvedValue({
    result: { ok: true, text: "unsafe output", durationMs: 3 },
    actualMicros: 0,
  });
  const verify = vi.spyOn(options.workers, "verifier");
  const report = await runDemo(options);
  expect(report?.cases[0].risks).toContain("invalid_proposal");
  expect(report?.cases[0].risks).toContain("invalid_proposal_format");
  expect(snapshot().results[0].risks).toContain("invalid_proposal_format");
  expect(snapshot().events).toContainEqual(
    expect.objectContaining({ stage: "fixer", event: "completed", reasonCode: "invalid_proposal_format" }),
  );
  expect(verify).not.toHaveBeenCalled();
  expect(JSON.stringify(snapshot())).not.toContain("unsafe output");
});

it.each(["chatgpt", "claude-plan"] as const)(
  "keeps the %s preflight separate and single-shot even when the connection fails",
  async (profile) => {
    let workspace = "";
    const invoke = vi.fn(
      async (request: import("../src/integrations/tirion/index.js").TirionRequest) => {
        workspace = request.cwd;
        expect(readdirSync(workspace)).toEqual([]);
        expect(request).toMatchObject({ profile, timeoutSeconds: 60 });
        expect(request.prompt).toContain("src/add.js");
        return transient;
      },
    );
    const result = await runDemo({ ...options, driver: sampleDriver(100, profile, invoke) });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(existsSync(workspace)).toBe(false);
    expect(result?.costMicros).toBeNull();
    expect(result?.synthetic).toBe(true);
  },
);
