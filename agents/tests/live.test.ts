import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InvestigationResult, RegressionCase } from "../../contracts/index.js";
import type { CheckJob } from "../src/execution/executor.js";
import type { ExecutionEvidence } from "../src/execution/types.js";
import type { TirionRequest } from "../src/integrations/tirion/index.js";
import { emptyBudget } from "../src/runtime/budget.js";
import { fixtureDriver } from "../src/runtime/fixtures.js";
import { type LiveExecutor, liveDriver, liveWorkers } from "../src/runtime/live.js";
import type { RepairContext, RepairDriver } from "../src/runtime/repair.js";
import { runWithVerification } from "../src/runtime/workflow.js";
import { createRepository } from "./support/repository.js";

// Offline: a real temporary Git history, a scripted model and a scripted sandbox.
const runId = "live-test";
const caseId = "live-case";
const SIGNATURE = "expected 2, received 0";
const bad = "export const add = (a, b) => a - b;\n";
const test = 'import { add } from "../src/add.js";\n';

let dir: string;
let casesDir: string;
let mirrorsDir: string;
let stateDir: string;
let commits: string[];
let driver: RepairDriver;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "live-"));
  casesDir = join(dir, "cases");
  mirrorsDir = join(dir, "mirrors");
  stateDir = join(dir, "state");
  mkdirSync(join(casesDir, caseId), { recursive: true });
  writeFileSync(
    join(casesDir, caseId, "repair.json"),
    JSON.stringify({
      source: "src/add.js",
      test: "tests/add.test.js",
      testCommand: ["node", "{test}"],
    }),
  );
  commits = createRepository(join(mirrorsDir, `${caseId}.git`), [
    { "src/add.js": "export const add = (a, b) => a + b;\n", "tests/add.test.js": test },
    { "src/add.js": bad },
    { "README.md": "notes\n" },
  ]);
  driver = { ...fixtureDriver, id: "test-live", invoke: vi.fn(fixtureDriver.invoke) };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function investigationFor(id: string, endpoints = commits): InvestigationResult {
  const [good, culprit, last] = endpoints;
  return {
    schemaVersion: 1,
    runId,
    caseId: id,
    good,
    bad: last,
    verdict: "identified",
    culprit,
    parent: good,
    candidates: [culprit],
    probes: [
      { commit: good, result: "good", reason: "passed" },
      { commit: last, result: "bad", reason: SIGNATURE },
      { commit: culprit, result: "bad", reason: SIGNATURE },
    ],
    durationMs: 1,
    evidenceRefs: [],
  };
}

function repairContext(): RepairContext {
  return {
    driver,
    deadlineMs: Date.now() + 60_000,
    state: { budget: emptyBudget(), artifacts: {} },
    checkpoint: () => {},
  };
}

const workersFor = (approvedSources: string[], extra = {}) =>
  liveWorkers({ runId, stateDir, casesDir, mirrorsDir, approvedSources, ...extra });

const histories = () => readdirSync(join(stateDir, "histories"));

describe("liveDriver", () => {
  it("pins the chosen profile and model, reserves half the budget and never reports usage", async () => {
    let workspace = "";
    const invoke = vi.fn(async (request: TirionRequest) => {
      workspace = request.cwd;
      expect(readdirSync(workspace)).toEqual([]);
      return { ok: true as const, text: "{}", durationMs: 1 };
    });
    const live = liveDriver({
      profile: "claude-plan",
      model: "claude-opus-5",
      runMicros: 101,
      invoke,
    });
    expect(live.id).toBe("live-claude-plan-claude-opus-5-v1");
    expect(live.id.startsWith("sample-")).toBe(false);
    expect(live.maxMicros).toBe(50);
    expect(live.limits).toEqual({
      runMicros: 101,
      caseMicros: 101,
      providerMicros: { tirion: 101, omega: 0 },
      backupMicros: 0,
    });
    const signal = new AbortController().signal;
    expect(await live.invoke("prompt", signal)).toMatchObject({ actualMicros: null });
    expect(invoke).toHaveBeenCalledWith({
      cwd: workspace,
      prompt: "prompt",
      signal,
      timeoutSeconds: 900,
      profile: "claude-plan",
      model: "claude-opus-5",
    });
    expect(existsSync(workspace)).toBe(false);
  });

  it("refuses models outside the profile's allowlist and budgets too small to split", () => {
    expect(() => liveDriver({ profile: "chatgpt", model: "claude-opus-5", runMicros: 10 })).toThrow(
      /Unsupported model/,
    );
    expect(() =>
      liveDriver({ profile: "claude-plan", model: "claude-opus-4", runMicros: 10 }),
    ).toThrow(/Unsupported model/);
    expect(() => liveDriver({ profile: "chatgpt", model: "gpt-6-luna", runMicros: 1 })).toThrow(
      /budget/,
    );
  });
});

describe("live Fixer", () => {
  it("never reads or sends source that is not approved or has no repair config", async () => {
    const { workers } = workersFor(["other-case"]);
    expect(await workers.fixer(investigationFor(caseId), 1, null, repairContext())).toMatchObject({
      status: "failed",
      reason: "source_not_approved",
      base: commits[2],
    });
    const unconfigured = workersFor(["other-case"]).workers;
    expect(
      await unconfigured.fixer(investigationFor("other-case"), 1, null, repairContext()),
    ).toMatchObject({ status: "failed", reason: "no_repair_config" });
    expect(driver.invoke).not.toHaveBeenCalled();
    expect(existsSync(join(stateDir, "histories"))).toBe(false);
  });

  it("refuses a file over the 24 KB limit without calling the model", async () => {
    const big = "big-case";
    mkdirSync(join(casesDir, big));
    writeFileSync(
      join(casesDir, big, "repair.json"),
      readFileSync(join(casesDir, caseId, "repair.json")),
    );
    const ids = createRepository(join(mirrorsDir, `${big}.git`), [
      { "src/add.js": "export const add = 1;\n", "tests/add.test.js": test },
      { "src/add.js": `${"// padding\n".repeat(2300)}export const add = 2;\n` },
      { "README.md": "notes\n" },
    ]);
    const { workers } = workersFor([big]);
    expect(await workers.fixer(investigationFor(big, ids), 1, null, repairContext())).toMatchObject(
      { status: "failed", reason: "source_too_large" },
    );
    expect(driver.invoke).not.toHaveBeenCalled();
    expect(histories()).toEqual([]);
  });

  it("sends the approved bad-commit files and returns a hashed proposal", async () => {
    const { workers } = workersFor([caseId]);
    const context = repairContext();
    const patch = await workers.fixer(investigationFor(caseId), 1, null, context);
    expect(patch).toMatchObject({ status: "proposed", base: commits[2], attempt: 1 });
    expect(driver.invoke).toHaveBeenCalledTimes(1);
    const prompt = vi.mocked(driver.invoke).mock.calls[0][0];
    expect(prompt).toContain("src/add.js");
    expect(prompt).toContain(JSON.stringify(bad));
    expect(Object.keys(context.state.artifacts)).toHaveLength(2);
    expect(histories()).toEqual([]);
  });
});

describe("live verification services", () => {
  const item = (): RegressionCase => ({
    schemaVersion: 1,
    caseId,
    repository: "test-local",
    good: commits[0],
    bad: commits[2],
    runtime: "node@24.8.0",
    build: ["true"],
    repro: ["node", "/case/repro.mjs"],
    suite: ["true"],
    failureSignature: SIGNATURE,
    timeoutMs: 1000,
  });

  it("binds the approved paths and leaves the gate missing without a scanner", async () => {
    const { services } = workersFor([caseId]);
    expect(services.id).toBe("docker-steps-v1");
    expect(services.plan(item(), "d".repeat(64))).toEqual({
      source: "src/add.js",
      test: "tests/add.test.js",
      project: "not-configured",
      candidate: null,
    });
    const target = {
      project: "not-configured",
      base: commits[2],
      candidate: "4".repeat(40),
      patchDigest: "d".repeat(64),
    };
    const call = { signal: new AbortController().signal, deadlineMs: Date.now() + 1000 };
    expect(await services.lookup(target, call)).toBeNull();
    expect(await services.poll(target, { ...target, taskId: "t" }, call)).toBeNull();
    const lookup = vi.fn(async () => null);
    const sonar = workersFor([caseId], {
      sonar: {
        project: "p",
        organization: "o",
        candidate: () => "5".repeat(40),
        lookup,
        poll: lookup,
      },
    }).services;
    expect(sonar.id).not.toBe(services.id);
    expect(sonar.plan(item(), "d".repeat(64))).toMatchObject({
      project: "p",
      candidate: "5".repeat(40),
    });
  });

  it("runs the real pipeline end to end without a scanner and reports unverified", async () => {
    const stored = new Map<string, ExecutionEvidence>();
    const trees: number[] = [];
    const evidence: LiveExecutor["evidence"] = {
      put: async (value) => {
        const ref = createHash("sha256").update(JSON.stringify(value)).digest("hex");
        stored.set(ref, value);
        return ref;
      },
      get: async (ref) => stored.get(ref) as ExecutionEvidence,
    };
    const createExecutor = vi.fn(
      async (): Promise<LiveExecutor> => ({
        evidence,
        environment: async () => "e".repeat(64),
        execute: async () => {
          throw new Error("investigation is scripted");
        },
        discard: async () => {},
        async check(job: CheckJob) {
          const tar = join(dir, `tree-${trees.length}.tar`);
          await job.tree(tar);
          trees.push(statSync(tar).size);
          const red = job.operation === "test" && job.diffSha256.length === 1;
          const result = {
            exitCode: red ? 1 : 0,
            signal: null,
            timedOut: false,
            cancelled: false,
            durationMs: 1,
          };
          const ref = await evidence.put({
            schemaVersion: 1,
            caseId: job.manifest.caseId,
            commit: job.commit,
            operation: job.operation,
            command: [...(job.testCommand ?? ["true"])],
            diffSha256: [...job.diffSha256],
            buildFailed: false,
            environment: "e".repeat(64),
            ...result,
            output: red ? "  1 failing\n\n  1) add:\n     Error: x\n" : "ok\n",
            outputTruncated: false,
          });
          return { ...result, buildFailed: false, evidenceRefs: [ref] };
        },
      }),
    );
    const live = workersFor([caseId], { createExecutor });
    const reportsDir = join(dir, "reports");
    const report = await runWithVerification({
      stateDir,
      reportsDir,
      runId,
      executionSha: "a".repeat(40),
      resume: false,
      queue: [item()],
      driver,
      services: live.services,
      workers: {
        ...live.workers,
        investigator: async () => true,
        bisector: async () => investigationFor(caseId),
      },
    });
    expect(report).toMatchObject({
      synthetic: false,
      totals: { cases: 1, ready: 0 },
      cases: [{ caseId, decision: "unverified" }],
    });
    expect(JSON.parse(readFileSync(join(reportsDir, `${runId}.json`), "utf8"))).toEqual(report);
    expect(readFileSync(join(reportsDir, `${runId}.md`), "utf8")).not.toContain("diff --git");
    expect(createExecutor).toHaveBeenCalledTimes(1);
    expect(trees).toHaveLength(5);
    expect(trees.every((size) => size > 0)).toBe(true);
    expect(driver.invoke).toHaveBeenCalledTimes(1);
    expect(histories()).toEqual([]);
  });
});
