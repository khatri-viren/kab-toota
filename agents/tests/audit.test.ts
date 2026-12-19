import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MorningReport, RunEvent } from "../../contracts/index.js";
import { auditRun, readAudit } from "../src/evaluation/audit.js";

const roots: string[] = [];
const sha = "a".repeat(40);
function validRun(durationSeconds = 21_599, completeRepair = true) {
  const start = Date.parse("2026-12-21T21:00:00.000Z");
  const makeEvent = (
    seq: number,
    offsetSeconds: number,
    stage: RunEvent["stage"],
    event: RunEvent["event"],
    caseId: string | null = null,
    extra: Partial<RunEvent> = {},
  ): RunEvent => ({
    schemaVersion: 1,
    runId: "overnight-1",
    caseId,
    seq,
    at: new Date(start + offsetSeconds * 1000).toISOString(),
    stage,
    event,
    attempt: 1,
    status: event,
    summary: `${stage} ${event}`,
    evidenceRefs: [],
    synthetic: false,
    ...extra,
  });
  const caseIds = Array.from({ length: 13 }, (_, index) => `case-${index + 1}`);
  const events: RunEvent[] = [
    makeEvent(1, 0, "run", "started", null, { executionSha: sha }),
    makeEvent(2, 1_000, "investigator", "started", "case-1"),
    makeEvent(3, 1_001, "investigator", "completed", "case-1"),
  ];
  if (completeRepair) {
    for (const [stage, at] of [
      ["bisector", 1_100],
      ["fixer", 1_200],
      ["verifier", 1_300],
    ] as const) {
      events.push(makeEvent(events.length + 1, at, stage, "started", "case-1"));
      if (stage === "fixer") {
        events.push(
          makeEvent(events.length + 1, at + 0.25, stage, "progress", "case-1"),
          makeEvent(events.length + 2, at + 0.25, stage, "progress", "case-1"),
        );
      }
      events.push(makeEvent(events.length + 1, at + 1, stage, "completed", "case-1"));
    }
  }
  caseIds.forEach((caseId, index) => {
    const at = Math.round(((index + 1) * durationSeconds) / (caseIds.length + 1));
    events.push(
      makeEvent(events.length + 1, at, "scribe", "started", caseId),
      makeEvent(events.length + 2, at + 0.5, "scribe", "progress", caseId),
      makeEvent(events.length + 3, at + 1, "scribe", "completed", caseId),
    );
  });
  events.push(
    makeEvent(events.length + 1, durationSeconds, "run", "finished", null, {
      elapsedMs: durationSeconds * 1000,
    }),
  );
  const report: MorningReport = {
    schemaVersion: 1,
    runId: "overnight-1",
    executionSha: sha,
    synthetic: false,
    start: events[0].at,
    end: events[events.length - 1].at,
    elapsedMs: durationSeconds * 1000,
    costMicros: null,
    interruptions: 0,
    totals: { cases: caseIds.length, ready: 0 },
    cases: caseIds.map((caseId) => ({
      caseId,
      verdict: "identified",
      decision: "unverified",
      risks: [],
      nextAction: "Review evidence.",
      evidenceRefs: [],
    })),
  };
  return { events, report, makeEvent, start };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("post-run audit", () => {
  it("marks a consistent six-hour real run eligible only for human review", () => {
    const run = validRun(21_600);
    const audit = auditRun(run.events, run.report);
    expect(audit).toMatchObject({
      eligibleForHumanReview: true,
      reasons: [],
      elapsedSeconds: 21_600,
      totals: { cases: 13, ready: 0 },
    });
    expect(audit.largestTimestampGapSeconds).toBeLessThanOrEqual(1_801);
    expect(JSON.stringify(audit)).not.toContain("Review evidence");
  });

  it("rejects diagnosis-only evidence, synthetic, resumed, mis-sequenced and SHA-mismatched runs", () => {
    const diagnosisOnly = validRun(21_600, false);
    expect(auditRun(diagnosisOnly.events, diagnosisOnly.report).reasons).toContain(
      "missing_repair_stages",
    );
    const base = validRun();
    expect(auditRun(base.events, base.report).reasons).toContain("run_too_short");
    const synthetic = validRun(21_600);
    synthetic.events = synthetic.events.map((event) => ({ ...event, synthetic: true }));
    synthetic.report.synthetic = true;
    expect(auditRun(synthetic.events, synthetic.report).reasons).toContain("synthetic_run");
    const resumed = validRun(21_600);
    resumed.events[1] = { ...resumed.events[1], event: "resumed" };
    expect(auditRun(resumed.events, resumed.report).reasons).toContain("interrupted_run");
    const sequence = validRun(21_600);
    sequence.events[1] = { ...sequence.events[1], seq: 9 };
    expect(auditRun(sequence.events, sequence.report).reasons).toContain("sequence_mismatch");
    const mismatch = validRun(21_600);
    mismatch.events[0] = { ...mismatch.events[0], executionSha: "b".repeat(40) };
    expect(auditRun(mismatch.events, mismatch.report).reasons).toContain("execution_sha_mismatch");
  });

  it("detects report, Scribe, timing, duplicate and gap inconsistencies without exposing prose", () => {
    const duplicate = validRun(21_600);
    duplicate.events[3] = { ...duplicate.events[3], seq: 3 };
    expect(auditRun(duplicate.events, duplicate.report).reasons).toContain("duplicate_event");
    const duplicateCompletion = validRun(21_600);
    const completionIndex = duplicateCompletion.events.findIndex(
      (event) => event.stage === "fixer" && event.event === "completed",
    );
    const completion = duplicateCompletion.events[completionIndex];
    duplicateCompletion.events.splice(completionIndex + 1, 0, {
      ...completion,
      seq: completion.seq + 1,
      at: new Date(Date.parse(completion.at) + 1).toISOString(),
    });
    duplicateCompletion.events.forEach((event, index) => {
      event.seq = index + 1;
    });
    expect(auditRun(duplicateCompletion.events, duplicateCompletion.report).reasons).toContain(
      "duplicate_event",
    );
    const scribe = validRun(21_600);
    const scribeCompletion = scribe.events.findIndex(
      (event) => event.stage === "scribe" && event.event === "completed",
    );
    scribe.events[scribeCompletion] = { ...scribe.events[scribeCompletion], caseId: "other-case" };
    expect(auditRun(scribe.events, scribe.report).reasons).toContain("scribe_mismatch");
    const totals = validRun(21_600);
    totals.report.totals.cases = 2;
    expect(auditRun(totals.events, totals.report).reasons).toContain("totals_mismatch");
    const gap = validRun(21_600);
    gap.events[1] = { ...gap.events[1], at: new Date(gap.start + 3_000_000).toISOString() };
    gap.events[2] = { ...gap.events[2], at: new Date(gap.start + 3_001_000).toISOString() };
    expect(auditRun(gap.events, gap.report).reasons).toContain("timestamp_gap");
    const reversed = validRun(21_600);
    reversed.events[3] = { ...reversed.events[3], at: reversed.events[1].at };
    expect(auditRun(reversed.events, reversed.report).reasons).toContain("timestamp_order");
    const unsafe = auditRun(gap.events, {
      ...gap.report,
      start: "private raw error: do not publish",
    });
    expect(JSON.stringify(unsafe)).not.toContain("private raw error");
  });

  it("reads JSONL and JSON locally and reports malformed/unreadable inputs safely", () => {
    const root = mkdtempSync(join(tmpdir(), "audit-"));
    roots.push(root);
    const run = validRun(21_600);
    const eventsFile = join(root, "events.jsonl");
    const reportFile = join(root, "report.json");
    writeFileSync(eventsFile, `${run.events.map((event) => JSON.stringify(event)).join("\n")}\n`);
    writeFileSync(reportFile, JSON.stringify(run.report));
    const before = readFileSync(eventsFile, "utf8");
    expect(readAudit(eventsFile, reportFile).eligibleForHumanReview).toBe(true);
    expect(readFileSync(eventsFile, "utf8")).toBe(before);
    expect(readAudit(eventsFile, join(root, "missing.json")).reasons).toEqual(["input_unreadable"]);
    writeFileSync(reportFile, "not json");
    expect(readAudit(eventsFile, reportFile).reasons).toEqual(["input_malformed"]);
  });
});
