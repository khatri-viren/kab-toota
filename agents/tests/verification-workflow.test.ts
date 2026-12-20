import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import { pollTarget } from "../src/integrations/sonar/index.js";
import { fixtureDriver, fixtureWorkers } from "../src/runtime/fixtures.js";
import { runDemo, runWithVerification, type VerifiedOptions } from "../src/runtime/workflow.js";

// Offline simulations of the trusted adapter boundary. Nothing leaves the temporary directory.
const runId = "verify-test";
let options: VerifiedOptions;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "verification-"));
  options = {
    stateDir: join(dir, "private"),
    reportsDir: join(dir, "reports"),
    runId,
    executionSha: "a".repeat(40),
    resume: false,
    queue: [{ ...synthetic(runId).RegressionCase, repository: "test-adapter" }],
    driver: { ...fixtureDriver, id: "test-adapter", invoke: vi.fn(fixtureDriver.invoke) },
    workers: { ...fixtureWorkers(runId), synthetic: false },
    services: {
      id: "test-isolation",
      plan: () => ({
        source: "src/add.js",
        test: "tests/add.test.js",
        project: "test-project",
        candidate: "4".repeat(40),
      }),
      execute: vi.fn(async (_, req) => ({
        ...(req.step === "red"
          ? ({ status: "failed", kind: "expected" } as const)
          : ({ status: "passed" } as const)),
        evidenceRefs: [`ev-${req.step}`],
        diffSha256: [...req.diffSha256],
      })),
      lookup: vi.fn(async (expected) => ({ ...expected, taskId: "task-1" })),
      poll: vi.fn(async (expected, saved, context) => {
        const request = vi
          .fn<typeof fetch>()
          .mockResolvedValueOnce(
            Response.json({
              task: {
                id: "task-1",
                type: "REPORT",
                componentKey: "test-project",
                status: "SUCCESS",
                analysisId: "analysis",
              },
            }),
          )
          .mockResolvedValueOnce(Response.json({ projectStatus: { status: "OK" } }));
        return pollTarget(expected, saved, { ...context, request, token: "test-only" });
      }),
    },
  };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("resumes a pending scan using committed evidence, then repairs torn reports without rerunning workers", async () => {
  const controller = new AbortController();
  vi.mocked(options.services.poll).mockImplementationOnce(async () => {
    controller.abort(new Error("interruption"));
    return null;
  });
  await expect(runWithVerification({ ...options, signal: controller.signal })).rejects.toThrow(
    /interruption/,
  );
  options.resume = true;
  const report = await runWithVerification(options);
  expect(report).toMatchObject({
    interruptions: 1,
    totals: { cases: 1, ready: 1 },
    cases: [{ decision: "ready_for_review", evidence: { scan: { analysisId: "analysis" } } }],
  });
  const json = join(options.reportsDir, `${runId}.json`);
  const md = join(options.reportsDir, `${runId}.md`);
  expect(JSON.parse(readFileSync(json, "utf8"))).toEqual(report);
  const original = readFileSync(md, "utf8");
  expect(original).not.toContain("diff --git");
  expect(original).toContain("ready_for_review");
  writeFileSync(md, "torn");
  await runWithVerification(options);
  expect(readFileSync(md, "utf8")).toBe(original);
  expect(options.driver.invoke).toHaveBeenCalledTimes(1);
  expect(options.services.execute).toHaveBeenCalledTimes(5);
  expect(options.services.lookup).toHaveBeenCalledTimes(1);
  expect(options.services.poll).toHaveBeenCalledTimes(2);
  expect(vi.mocked(options.services.poll).mock.calls[1][1].taskId).toBe("task-1");
});

it("passes only the failing Fixer test excerpt to the second attempt", async () => {
  let failedGreen = false;
  vi.mocked(options.services.execute).mockImplementation(async (_item, request) => {
    if (request.step === "green" && !failedGreen) {
      failedGreen = true;
      return {
        status: "failed",
        testFailure: `Failing test: section source text passes to the function\nAssertion: values must be strictly equal\nExpected: 'hello'\nActual: 'llo{{'`,
        evidenceRefs: [`ev-${request.step}`],
        diffSha256: [...request.diffSha256],
      };
    }
    return {
      ...(request.step === "red"
        ? ({ status: "failed", kind: "expected" } as const)
        : ({ status: "passed" } as const)),
      evidenceRefs: [`ev-${request.step}`],
      diffSha256: [...request.diffSha256],
    };
  });
  await runWithVerification(options);
  expect(options.driver.invoke).toHaveBeenCalledTimes(2);
  const retryPrompt = vi.mocked(options.driver.invoke).mock.calls[1][0];
  expect(retryPrompt).toContain("Stage failed: green");
  expect(retryPrompt).toContain("Failing test: section source text passes to the function");
  expect(retryPrompt).toContain("Expected: 'hello'");
  expect(retryPrompt).toContain("Actual: 'llo{{'");
  expect(retryPrompt).not.toContain("REPRO_SECRET_MARKER");
});

it("rechecks the second proposal after new quality findings and never requests a third", async () => {
  vi.mocked(options.services.poll).mockImplementation(async (expected) => ({
    scan: { ...expected, analysisId: "blocked", gate: "fail" },
    failedMetrics: ["new_coverage", "private output"],
  }));
  const report = await runWithVerification(options);
  expect(report?.cases[0]).toMatchObject({
    decision: "needs_work",
    evidence: { patch: { attempt: 2 } },
  });
  expect(options.services.execute).toHaveBeenCalledTimes(10);
  expect(options.driver.invoke).toHaveBeenCalledTimes(2);
  const feedback = vi.mocked(options.driver.invoke).mock.calls[1][0];
  expect(feedback).toContain("new_coverage");
  expect(feedback).not.toContain("private output");
});

it("withholds a mismatched receipt and never retries missing evidence", async () => {
  vi.mocked(options.services.lookup).mockImplementationOnce(async (expected) => ({
    ...expected,
    candidate: "8".repeat(40),
    taskId: "wrong",
  }));
  expect((await runWithVerification(options))?.cases[0].decision).toBe("unverified");
  expect(options.services.poll).not.toHaveBeenCalled();
  expect(options.driver.invoke).toHaveBeenCalledTimes(1);
});

it("never promotes a demo driver or resumes a demo as a verified run", async () => {
  expect(() => runWithVerification({ ...options, driver: fixtureDriver })).toThrow(/demo/);
  expect(() =>
    runWithVerification({ ...options, queue: [synthetic(runId).RegressionCase] }),
  ).toThrow(/demo/);
  const report = await runDemo({ ...options, workers: fixtureWorkers(runId) });
  expect(report?.cases[0]).toMatchObject({
    decision: "unverified",
    evidence: { checks: { before: "fail", after: "pass" } },
  });
  await expect(runWithVerification({ ...options, resume: true })).rejects.toThrow(/fingerprint/);
});
