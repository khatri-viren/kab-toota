import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import {
  createTargetSubmission,
  pollTarget,
  type Receipt,
  SubmissionDenied,
  submissionKey,
  type Target,
  type TargetScanner,
} from "../src/integrations/sonar/index.js";
import { fixtureDriver, fixtureWorkers } from "../src/runtime/fixtures.js";
import { runWithVerification, type VerifiedOptions } from "../src/runtime/workflow.js";

// Everything here is an offline fake of the trusted scanner boundary: no network, token or upload.
const runId = "submit-test";
const project = "target-project";
const config = { approvedProjects: [project], productProjects: ["product-project"] };
const sample: Target = {
  project,
  base: "1".repeat(40),
  candidate: "4".repeat(40),
  patchDigest: "a".repeat(64),
};

type Mode = "ok" | "lost" | "reject" | "deny" | "wrong";

/** In-memory scanner. `lost` accepts the bytes but the response never arrives. */
function fakeScanner(mode: Mode = "ok") {
  const server = new Map<string, Receipt>();
  const state = { mode };
  const scanner = {
    lookup: vi.fn<TargetScanner["lookup"]>(async (_, key) => server.get(key) ?? null),
    submit: vi.fn<TargetScanner["submit"]>(async (expected, key) => {
      if (state.mode === "deny") throw new SubmissionDenied();
      if (state.mode === "reject") throw new Error("network down");
      const saved = {
        ...expected,
        taskId: `task-${server.size + 1}`,
        ...(state.mode === "wrong" ? { candidate: "8".repeat(40) } : {}),
      };
      server.set(key, saved);
      if (state.mode === "lost") throw new Error("connection reset");
      return saved;
    }),
  };
  return { scanner, server, state };
}

describe("createTargetSubmission", () => {
  const { scanner } = fakeScanner();
  const context = () => ({ signal: new AbortController().signal, deadlineMs: Date.now() + 60_000 });

  it("fails closed without a real approved non-product configuration", () => {
    const bad = [
      { approvedProjects: [], productProjects: ["product-project"] },
      { approvedProjects: [project], productProjects: [] },
      { approvedProjects: ["product-project"], productProjects: ["product-project"] },
      { approvedProjects: ["fixture-project"], productProjects: ["product-project"] },
      { approvedProjects: ["demo"], productProjects: ["product-project"] },
      { approvedProjects: ["bad key!"], productProjects: ["product-project"] },
    ];
    for (const entry of bad) expect(() => createTargetSubmission(entry, scanner)).toThrow();
    // @ts-expect-error deliberately invalid: a scanner without a submit operation
    expect(() => createTargetSubmission(config, { lookup: scanner.lookup })).toThrow(/No approved/);
    expect(() => createTargetSubmission(config, scanner)).not.toThrow();
  });

  it("binds every call to the approved project, distinct candidate and exact receipt", async () => {
    const fake = fakeScanner();
    const submission = createTargetSubmission(config, fake.scanner);
    const key = submissionKey(sample);
    for (const other of [
      { ...sample, project: "other-project" },
      { ...sample, project: "product-project" },
      { ...sample, candidate: sample.base },
    ]) {
      await expect(submission.submit(other, submissionKey(other), context())).rejects.toThrow(
        /denied/,
      );
      // Outside the approval is a refusal, never an empty answer that could lead to a submit.
      await expect(submission.lookup(other, context())).rejects.toThrow(/denied/);
    }
    await expect(submission.submit(sample, "b".repeat(64), context())).rejects.toThrow(/denied/);
    expect(fake.scanner.submit).not.toHaveBeenCalled();
    expect(fake.scanner.lookup).not.toHaveBeenCalled();

    await expect(submission.submit(sample, key, context())).resolves.toMatchObject({
      ...sample,
      taskId: "task-1",
    });
    await expect(submission.lookup(sample, context())).resolves.toMatchObject({ taskId: "task-1" });

    fake.state.mode = "wrong";
    const next = { ...sample, patchDigest: "c".repeat(64) };
    await expect(submission.submit(next, submissionKey(next), context())).rejects.toThrow(/match/);
    // A receipt issued for other bytes is a conflict, not absence: lookup must not return null.
    fake.server.set(submissionKey(next), { ...sample, taskId: "task-9" });
    await expect(submission.lookup(next, context())).rejects.toThrow(/does not match/);
  });

  it("refuses to submit once the deadline has passed", async () => {
    const fake = fakeScanner();
    const submission = createTargetSubmission(config, fake.scanner);
    await expect(
      submission.submit(sample, submissionKey(sample), {
        signal: new AbortController().signal,
        deadlineMs: Date.now() - 1,
      }),
    ).rejects.toThrow(/denied/);
    expect(fake.scanner.submit).not.toHaveBeenCalled();
  });

  it("never starts an already aborted submission", async () => {
    const fake = fakeScanner();
    const submission = createTargetSubmission(config, fake.scanner);
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    await expect(
      submission.submit(sample, submissionKey(sample), {
        signal: controller.signal,
        deadlineMs: Date.now() + 1000,
      }),
    ).rejects.toThrow(/stop/);
    expect(fake.scanner.submit).not.toHaveBeenCalled();
  });
});

describe("verification with trusted submission", () => {
  let dir: string;
  let shared: Omit<VerifiedOptions, "services">;
  let options: VerifiedOptions;
  let fake: ReturnType<typeof fakeScanner>;
  const journal = () => readFileSync(join(options.stateDir, runId, "journal.json"), "utf8");

  function build(mode: Mode = "ok", withSubmit = true) {
    fake = fakeScanner(mode);
    const trusted = createTargetSubmission(config, fake.scanner);
    const base: VerifiedOptions["services"] = {
      id: "test-submission",
      plan: () => ({
        source: "src/add.js",
        test: "tests/add.test.js",
        project,
        candidate: "4".repeat(40),
      }),
      execute: vi.fn(async (_, req) => ({
        ...(req.step === "red"
          ? ({ status: "failed", kind: "expected" } as const)
          : ({ status: "passed" } as const)),
        evidenceRefs: [`ev-${req.step}`],
        diffSha256: [...req.diffSha256],
      })),
      lookup: vi.fn(trusted.lookup),
      poll: vi.fn(async (expected, saved, context) => {
        const request = vi
          .fn<typeof fetch>()
          .mockResolvedValueOnce(
            Response.json({
              task: {
                id: saved.taskId,
                type: "REPORT",
                componentKey: project,
                status: "SUCCESS",
                analysisId: "analysis",
              },
            }),
          )
          .mockResolvedValueOnce(Response.json({ projectStatus: { status: "OK" } }));
        return pollTarget(expected, saved, { ...context, request, token: "test-only" });
      }),
    };
    if (withSubmit) base.submit = vi.fn(trusted.submit);
    options = { ...shared, services: base };
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "submission-"));
    shared = {
      stateDir: join(dir, "private"),
      reportsDir: join(dir, "reports"),
      runId,
      executionSha: "a".repeat(40),
      resume: false,
      queue: [{ ...synthetic(runId).RegressionCase, repository: "test-adapter" }],
      driver: { ...fixtureDriver, id: "test-adapter", invoke: vi.fn(fixtureDriver.invoke) },
      workers: { ...fixtureWorkers(runId), synthetic: false },
    };
    build();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const decision = (report: Awaited<ReturnType<typeof runWithVerification>>) =>
    report?.cases[0].decision;

  it("submits once after tests pass, with the intent saved before the side effect", async () => {
    let seen = "";
    const { submit } = options.services;
    if (!submit) throw new Error("test setup");
    options.services.submit = vi.fn(async (expected, key, context) => {
      seen = journal();
      expect(options.services.execute).toHaveBeenCalledTimes(5);
      expect(key).toBe(submissionKey(expected));
      return submit(expected, key, context);
    });
    const report = await runWithVerification(options);
    expect(decision(report)).toBe("ready_for_review");
    expect(report?.cases[0].evidence).toMatchObject({ scan: { analysisId: "analysis" } });
    expect(seen).toContain('"state":"submitting"');
    expect(options.services.submit).toHaveBeenCalledTimes(1);
    expect(fake.scanner.submit).toHaveBeenCalledTimes(1);
    expect(vi.mocked(options.services.poll).mock.calls[0][1].taskId).toBe("task-1");
  });

  it("stays lookup-only without an explicit submit adapter", async () => {
    build("ok", false);
    expect(decision(await runWithVerification(options))).toBe("unverified");
    expect(fake.scanner.submit).not.toHaveBeenCalled();
    expect(options.services.poll).not.toHaveBeenCalled();
  });

  it("uses an existing receipt instead of submitting", async () => {
    vi.mocked(options.services.lookup).mockImplementationOnce(async (expected) => ({
      ...expected,
      taskId: "task-existing",
    }));
    expect(decision(await runWithVerification(options))).toBe("ready_for_review");
    expect(options.services.submit).not.toHaveBeenCalled();
  });

  it("never submits when a test check does not pass", async () => {
    vi.mocked(options.services.execute).mockImplementation(async (_, req) => ({
      ...(req.step === "red" || req.step === "green"
        ? ({ status: "failed", kind: "expected" } as const)
        : ({ status: "passed" } as const)),
      evidenceRefs: [`ev-${req.step}`],
      diffSha256: [...req.diffSha256],
    }));
    expect(decision(await runWithVerification(options))).toBe("needs_work");
    expect(options.services.submit).not.toHaveBeenCalled();
  });

  it("reconciles a lost response by lookup in the same run without replaying", async () => {
    build("lost");
    expect(decision(await runWithVerification(options))).toBe("ready_for_review");
    expect(fake.scanner.submit).toHaveBeenCalledTimes(1);
    expect(options.services.lookup).toHaveBeenCalledTimes(2);
  });

  it("treats an unreconciled failure as uncertain and never submits again", async () => {
    build("reject");
    expect(decision(await runWithVerification(options))).toBe("unverified");
    expect(fake.scanner.submit).toHaveBeenCalledTimes(1);
    expect(options.services.poll).not.toHaveBeenCalled();
  });

  it("resumes an interrupted submission by lookup alone", async () => {
    const controller = new AbortController();
    const { submit } = options.services;
    if (!submit) throw new Error("test setup");
    vi.mocked(submit).mockImplementationOnce(async (expected, key, context) => {
      // The scanner accepted the bytes, then this process was interrupted.
      await submit(expected, key, context);
      controller.abort(new Error("interruption"));
      throw new Error("connection reset");
    });
    await expect(runWithVerification({ ...options, signal: controller.signal })).rejects.toThrow(
      /interruption/,
    );
    expect(journal()).toContain('"state":"submitting"');
    options.resume = true;
    expect(decision(await runWithVerification(options))).toBe("ready_for_review");
    expect(fake.scanner.submit).toHaveBeenCalledTimes(1);
    expect(options.services.execute).toHaveBeenCalledTimes(5);
    expect(vi.mocked(options.services.poll).mock.calls[0][1].taskId).toBe("task-1");
  });

  it("does not replay when interruption left no receipt", async () => {
    build("reject");
    const controller = new AbortController();
    vi.mocked(fake.scanner.submit).mockImplementationOnce(async () => {
      controller.abort(new Error("interruption"));
      throw new Error("killed mid-flight");
    });
    await expect(runWithVerification({ ...options, signal: controller.signal })).rejects.toThrow(
      /interruption/,
    );
    options.resume = true;
    expect(decision(await runWithVerification(options))).toBe("unverified");
    expect(fake.scanner.submit).toHaveBeenCalledTimes(1);
    expect(options.services.lookup).toHaveBeenCalledTimes(2);
    expect(options.services.poll).not.toHaveBeenCalled();
  });

  it("records a certain denial and withholds the verdict", async () => {
    build("deny");
    expect(decision(await runWithVerification(options))).toBe("unverified");
    expect(fake.scanner.submit).toHaveBeenCalledTimes(1);
    expect(fake.scanner.lookup).toHaveBeenCalledTimes(1);
  });

  it("withholds a receipt that does not match the exact reviewed target", async () => {
    build("wrong");
    expect(decision(await runWithVerification(options))).toBe("unverified");
    expect(fake.scanner.submit).toHaveBeenCalledTimes(1);
    expect(options.services.poll).not.toHaveBeenCalled();
  });

  it("does not submit an unapproved project, even from a misconfigured plan", async () => {
    options.services.plan = () => ({
      source: "src/add.js",
      test: "tests/add.test.js",
      project: "product-project",
      candidate: "4".repeat(40),
    });
    expect(decision(await runWithVerification(options))).toBe("unverified");
    expect(fake.scanner.submit).not.toHaveBeenCalled();
    expect(fake.scanner.lookup).not.toHaveBeenCalled();
  });

  it("treats a mismatched receipt as a conflict, never as absence, and does not submit", async () => {
    const expected = { ...sample, patchDigest: "c".repeat(64) };
    // Through the trusted wrapper: the scanner already holds a receipt for other bytes.
    options.services.plan = () => ({
      source: "src/add.js",
      test: "tests/add.test.js",
      project,
      candidate: sample.candidate,
    });
    vi.mocked(fake.scanner.lookup).mockImplementation(async () => ({
      ...expected,
      candidate: "8".repeat(40),
      taskId: "task-other",
    }));
    expect(decision(await runWithVerification(options))).toBe("unverified");
    expect(fake.scanner.lookup).toHaveBeenCalled();
    expect(options.services.submit).not.toHaveBeenCalled();
    expect(fake.scanner.submit).not.toHaveBeenCalled();
    expect(options.services.poll).not.toHaveBeenCalled();
  });

  it("does not submit after a plain lookup returns a mismatched receipt", async () => {
    // A lookup adapter that returns the receipt instead of throwing is still withheld.
    vi.mocked(options.services.lookup).mockImplementation(async (found) => ({
      ...found,
      project: "other-project",
      taskId: "task-other",
    }));
    expect(decision(await runWithVerification(options))).toBe("unverified");
    expect(options.services.submit).not.toHaveBeenCalled();
    expect(fake.scanner.submit).not.toHaveBeenCalled();
    expect(options.services.poll).not.toHaveBeenCalled();
  });

  it("does not submit when the deadline expires during lookup", async () => {
    const realNow = Date.now.bind(Date);
    const clock = vi.spyOn(Date, "now");
    vi.mocked(options.services.lookup).mockImplementationOnce(async (_, context) => {
      clock.mockImplementation(() => Math.max(realNow(), context.deadlineMs + 1));
      return null;
    });
    try {
      expect(decision(await runWithVerification(options))).toBe("unverified");
    } finally {
      clock.mockRestore();
    }
    expect(options.services.lookup).toHaveBeenCalledTimes(1);
    expect(options.services.submit).not.toHaveBeenCalled();
    expect(fake.scanner.submit).not.toHaveBeenCalled();
    expect(journal()).not.toContain("submitting");
  });
});
