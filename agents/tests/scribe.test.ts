import { expect, it } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import type { RunEvent } from "../../contracts/index.js";
import { describeCase, reconcile } from "../src/scribe/index.js";
import { patchDigest } from "../src/verifier/index.js";

const runId = "scribe-test";
const {
  RegressionCase: item,
  InvestigationResult: investigation,
  PatchProposal: patch,
  VerificationResult: verification,
  MorningReport: report,
  RunEvent: event,
} = synthetic(runId);
const input = { investigation, patch, verification };
const events: RunEvent[] = [
  { ...event, stage: "run", caseId: null, executionSha: report.executionSha },
  { ...event, stage: "scribe", event: "completed", seq: 2 },
  { ...event, stage: "run", caseId: null, event: "finished", seq: 3, elapsedMs: 0 },
];

it("reports incomplete and ambiguous cases without inventing evidence", () => {
  expect(describeCase(runId, item, {}, false)).toMatchObject({
    decision: "not_attempted",
    evidence: { checks: null, scan: null, patch: null },
  });
  const ambiguous = { ...investigation, verdict: "ambiguous" as const, culprit: null };
  expect(describeCase(runId, item, { investigation: ambiguous }, false)).toMatchObject({
    verdict: "ambiguous",
    evidence: { candidates: ambiguous.candidates },
  });
});

it("publishes safe categories for ledger skips without exporting reason prose", () => {
  const cases = [
    ["repro timed out", "timeout"],
    ["build timed out (run 2)", "timeout"],
    ["Build failed (exit 1)", "build_failed"],
    ["Build failed (SIGKILL) (run 3)", "build_failed"],
    ["Repro could not start (exit 126) (run 2)", "missing_dependency"],
    ["Repro could not start (exit 127)", "missing_dependency"],
    ["Repro failed (exit 2) without the expected signature (run 2)", "unrelated_failure"],
    [
      "Repro failed (exit 1) without the expected signature; output was truncated",
      "unrelated_failure",
    ],
    ["Repro could not start (exit 2)", "unclassified"],
    ["Repro was killed (SIGKILL)", "unclassified"],
    ["Build failed (exit 1) with private detail", "unclassified"],
    ["private error trace", "unclassified"],
  ] as const;
  const probes = cases.map(([reason]) => ({
    commit: item.good,
    result: "skip" as const,
    reason,
  }));
  const entry = describeCase(
    runId,
    item,
    { investigation: { ...investigation, probes, verdict: "ambiguous", culprit: null } },
    false,
  );
  expect(entry.evidence?.probes.map((p) => p.skipReason)).toEqual(cases.map(([, code]) => code));
  expect(JSON.stringify(entry)).not.toContain("exit 1");
  expect(JSON.stringify(entry)).not.toContain("private detail");
  expect(JSON.stringify(entry)).not.toContain("private error trace");
});

it("gives identified real cases diagnosis-only guidance until repair and verification exist", () => {
  const diagnosis = describeCase(runId, item, { investigation }, false);
  expect(diagnosis.nextAction).toContain("Diagnosis only");
  expect(diagnosis.nextAction).toContain("no reviewable patch");
  expect(diagnosis.nextAction).toContain("Generate a repair and run verification next.");
  expect(describeCase(runId, item, { investigation }, true).nextAction).toBe(
    "Run a real investigation before review.",
  );
  if (patch.status !== "proposed") throw new Error("Expected fixture patch");
  expect(describeCase(runId, item, { investigation, patch }, false).nextAction).toBe(
    "Resolve investigation or generation blockers before retrying.",
  );
});

it("withholds private reasons and feedback, retaining structured results", () => {
  const untrusted = "not for export /Users/user/target";
  const result = describeCase(
    runId,
    item,
    {
      ...input,
      investigation: {
        ...investigation,
        probes: investigation.probes.map((p) => ({ ...p, reason: untrusted })),
      },
      verification: { ...verification, feedback: untrusted },
    },
    true,
  );
  expect(result.evidence?.checks?.repro).toBe("pass");
  expect(JSON.stringify(result)).not.toContain(untrusted);
  const failure = describeCase(
    runId,
    item,
    {
      investigation,
      patch: {
        schemaVersion: 1,
        runId,
        caseId: item.caseId,
        attempt: 1,
        base: item.bad,
        status: "failed",
        reason: untrusted,
      },
    },
    false,
  );
  expect(failure.risks).toEqual(["Repair generation failed."]);
});

it("rejects foreign, stale, synthetic or incomplete evidence for review", () => {
  if (patch.status !== "proposed") throw new Error("Expected fixture patch");
  const approved = {
    ...verification,
    decision: "ready_for_review" as const,
    evidenceRefs: ["suite"],
    scan: {
      project: "sample",
      analysisId: "analysis",
      base: item.bad,
      candidate: "4".repeat(40),
      patchDigest: patchDigest(patch),
      gate: "pass" as const,
    },
  };
  const describe = (change: Partial<typeof verification>, demo = false) =>
    describeCase(runId, item, { ...input, verification: { ...approved, ...change } }, demo);
  expect(describe({}).decision).toBe("ready_for_review");
  for (const change of [
    { runId: "other" },
    { attempt: 2 },
    { scan: null },
    { scan: { ...approved.scan, base: item.good } },
    { after: "fail" as const },
  ]) {
    expect(() => describe(change)).toThrow();
  }
  expect(() => describe({}, true)).toThrow();
});

it("reconciles ordered events, unique cases, totals and identifiers before export", () => {
  expect(() => reconcile(report, events)).not.toThrow();
  expect(() => reconcile(report, events.slice(1))).toThrow();
  expect(() => reconcile({ ...report, totals: { cases: 1, ready: 1 } }, events)).toThrow();
  expect(() =>
    reconcile({ ...report, cases: [...report.cases, ...report.cases] }, events),
  ).toThrow();
  expect(() =>
    reconcile(
      { ...report, cases: [{ ...report.cases[0], evidenceRefs: [`ghp_${"x".repeat(25)}`] }] },
      events,
    ),
  ).toThrow(/secret/);
});
