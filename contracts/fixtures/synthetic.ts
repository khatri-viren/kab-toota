// Synthetic handoffs, never submission evidence. No command below is executed.
import type {
  InvestigationResult,
  MorningReport,
  PatchProposal,
  RegressionCase,
  RunEvent,
  VerificationResult,
} from "../index.js";

const good = "1".repeat(40);
const bad = "3".repeat(40);
const culprit = "2".repeat(40);
export const syntheticRetryFeedback =
  "Stage failed: green (the Fixer-written test failed with the proposed fix).\n\nFixer test failure (sanitized):\nFailing test: synthetic example assertion\nAssertion: values must be strictly equal\nExpected: 2\nActual: 3";

const manifest: RegressionCase = {
  schemaVersion: 1,
  caseId: "synthetic-add",
  repository: "fixture:calculator",
  good,
  bad,
  runtime: "node@24.8.0",
  build: ["npm", "run", "build"],
  repro: ["node", "repro.js"],
  suite: ["npm", "test"],
  failureSignature: "expected 2, received 0",
  timeoutMs: 10000,
};

export function synthetic(runId: string, caseId = manifest.caseId) {
  const identity = { schemaVersion: 1 as const, runId, caseId };
  const investigation: InvestigationResult = {
    ...identity,
    good,
    bad,
    verdict: "identified",
    culprit,
    parent: good,
    candidates: [culprit],
    probes: [
      { commit: good, result: "good", reason: "passed" },
      { commit: bad, result: "bad", reason: manifest.failureSignature },
      { commit: culprit, result: "bad", reason: manifest.failureSignature },
    ],
    durationMs: 0,
    evidenceRefs: ["synthetic-probe"],
  };
  const patch: PatchProposal = {
    ...identity,
    attempt: 1,
    status: "proposed",
    base: bad,
    test: { ref: "synthetic-test", sha256: "a".repeat(64) },
    implementation: { ref: "synthetic-source", sha256: "b".repeat(64) },
  };
  const verification: VerificationResult = {
    ...identity,
    attempt: 1,
    decision: "unverified",
    baseline: "pass",
    before: "fail",
    after: "pass",
    suite: "pass",
    repro: "pass",
    scan: null,
    feedback: "No actual target analysis in demo mode",
    evidenceRefs: [],
  };
  const at = "2026-12-19T00:00:00.000Z";
  const event: RunEvent = {
    ...identity,
    seq: 1,
    at,
    stage: "investigator",
    event: "started",
    attempt: 1,
    status: "running",
    summary: "Synthetic endpoint checks",
    synthetic: true,
    evidenceRefs: [],
  };
  const report: MorningReport = {
    schemaVersion: 1,
    runId,
    executionSha: "0".repeat(40),
    synthetic: true,
    start: at,
    end: at,
    elapsedMs: 0,
    costMicros: 0,
    interruptions: 0,
    totals: { cases: 1, ready: 0 },
    cases: [
      {
        caseId,
        verdict: "identified",
        decision: "unverified",
        evidenceRefs: [],
        risks: ["Synthetic data only"],
        nextAction: "Run a real investigation",
        evidence: {
          good,
          bad,
          culprit,
          parent: good,
          candidates: [culprit],
          probes: investigation.probes.map(({ commit, result }) => ({ commit, result })),
          investigationMs: 0,
          patch: { attempt: 1, test: patch.test, implementation: patch.implementation },
          checks: { baseline: "pass", before: "fail", after: "pass", repro: "pass", suite: "pass" },
          scan: null,
        },
      },
    ],
  };
  return {
    RegressionCase: { ...manifest, caseId },
    InvestigationResult: investigation,
    PatchProposal: patch,
    VerificationResult: verification,
    RunEvent: event,
    MorningReport: report,
  };
}
