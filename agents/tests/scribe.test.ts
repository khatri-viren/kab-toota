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

it("publishes only recognized skip categories, not raw failure text", () => {
  const probes = ["timeout", "private error trace"].map((reason) => ({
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
  expect(entry.evidence?.probes.map((p) => p.skipReason)).toEqual(["timeout", "unclassified"]);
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
