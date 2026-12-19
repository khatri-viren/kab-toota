import { readFileSync } from "node:fs";
import { z } from "zod";
import {
  MorningReport,
  RunEvent,
  type RunEvent as RunEventType,
} from "../../../contracts/index.js";

const MIN_ELAPSED_SECONDS = 21_600;
// A half-hour without any journal event is an unexplained gap for this unattended run.
const MAX_GAP_SECONDS = 1_800;

export const AuditReason = z.enum([
  "invalid_events",
  "invalid_report",
  "empty_events",
  "sequence_mismatch",
  "duplicate_event",
  "timestamp_invalid",
  "timestamp_order",
  "timestamp_outside_run",
  "run_identity_mismatch",
  "execution_sha_mismatch",
  "synthetic_run",
  "interrupted_run",
  "run_not_terminal",
  "elapsed_mismatch",
  "run_too_short",
  "timestamp_gap",
  "scribe_mismatch",
  "no_substantive_work",
  "missing_repair_stages",
  "totals_mismatch",
  "case_duplicate",
  "input_unreadable",
  "input_malformed",
]);
export type AuditReason = z.infer<typeof AuditReason>;

export const RunAudit = z.strictObject({
  schemaVersion: z.literal(1),
  eligibleForHumanReview: z.boolean(),
  reasons: z.array(AuditReason),
  runId: z.string().nullable(),
  executionSha: z.string().nullable(),
  elapsedSeconds: z.number().nonnegative().nullable(),
  totals: z.strictObject({ cases: z.number().nonnegative(), ready: z.number().nonnegative() }),
  eventCount: z.number().nonnegative(),
  largestTimestampGapSeconds: z.number().nonnegative().nullable(),
});
export type RunAudit = z.infer<typeof RunAudit>;

function result(
  reasons: Set<AuditReason>,
  report: z.infer<typeof MorningReport> | undefined,
  eventCount: number,
  elapsedSeconds: number | null,
  largestTimestampGapSeconds: number | null,
): RunAudit {
  const codes = [...reasons];
  return RunAudit.parse({
    schemaVersion: 1,
    eligibleForHumanReview: codes.length === 0,
    reasons: codes,
    runId: report?.runId ?? null,
    executionSha: report?.executionSha ?? null,
    elapsedSeconds,
    totals: report?.totals ?? { cases: 0, ready: 0 },
    eventCount,
    largestTimestampGapSeconds,
  });
}

/**
 * Check whether sanitized exports are internally consistent and meet the six-hour
 * unattended-run bar. Eligibility means only that a human may review the run; it
 * is not a certification of the work, artifacts, costs, or underlying claims.
 */
export function auditRun(events: readonly RunEventType[], report: unknown): RunAudit {
  const reasons = new Set<AuditReason>();
  const parsedReport = MorningReport.safeParse(report);
  const validEvents = z.array(RunEvent).safeParse(events);
  if (!parsedReport.success) reasons.add("invalid_report");
  if (!validEvents.success) reasons.add("invalid_events");
  const reportValue = parsedReport.success ? parsedReport.data : undefined;
  const rows = validEvents.success ? validEvents.data : [];
  if (rows.length === 0) reasons.add("empty_events");

  let elapsedSeconds: number | null = null;
  let largestGap: number | null = null;
  const parsedTimes: number[] = [];
  for (const event of rows) {
    const timestamp = Date.parse(event.at);
    if (!Number.isFinite(timestamp) || !event.at.endsWith("Z")) reasons.add("timestamp_invalid");
    parsedTimes.push(timestamp);
  }

  const seenSeq = new Set<number>();
  const seenLogical = new Set<string>();
  rows.forEach((event, index) => {
    if (event.seq !== index + 1) reasons.add("sequence_mismatch");
    if (seenSeq.has(event.seq)) reasons.add("duplicate_event");
    seenSeq.add(event.seq);
    const key = `${event.runId}\u0000${event.caseId ?? ""}\u0000${event.stage}\u0000${event.event}\u0000${event.attempt}`;
    if (event.event !== "progress") {
      if (seenLogical.has(key)) reasons.add("duplicate_event");
      seenLogical.add(key);
    }
    if (
      reportValue &&
      (event.runId !== reportValue.runId || event.synthetic !== reportValue.synthetic)
    )
      reasons.add("run_identity_mismatch");
    if (event.event === "resumed") reasons.add("interrupted_run");
    if (event.synthetic) reasons.add("synthetic_run");
    if (index > 0 && parsedTimes[index] < parsedTimes[index - 1]) reasons.add("timestamp_order");
  });

  if (parsedTimes.length > 1 && parsedTimes.every(Number.isFinite)) {
    largestGap = 0;
    for (let i = 1; i < parsedTimes.length; i++) {
      largestGap = Math.max(largestGap, (parsedTimes[i] - parsedTimes[i - 1]) / 1000);
    }
    if (largestGap > MAX_GAP_SECONDS) reasons.add("timestamp_gap");
  }

  const first = rows[0];
  const last = rows.at(-1);
  const runEvents = rows.filter((event) => event.stage === "run");
  if (runEvents.length !== 2) reasons.add("run_not_terminal");
  const starts = new Set<string>();
  const terminals = new Set<string>();
  for (const event of rows) {
    if (event.stage === "run") continue;
    const key = `${event.caseId ?? ""}\\u0000${event.stage}\\u0000${event.attempt}`;
    if (event.event === "started") {
      if (starts.has(key) || terminals.has(key)) reasons.add("sequence_mismatch");
      starts.add(key);
    } else if (event.event === "progress") {
      if (!starts.has(key) || terminals.has(key)) reasons.add("sequence_mismatch");
    } else if (event.event === "completed" || event.event === "failed") {
      if (!starts.has(key)) reasons.add("sequence_mismatch");
      if (terminals.has(key)) reasons.add("duplicate_event");
      terminals.add(key);
    } else if (event.event === "skipped") {
      if (terminals.has(key)) reasons.add("duplicate_event");
      terminals.add(key);
    }
  }
  if ([...starts].some((key) => !terminals.has(key))) reasons.add("sequence_mismatch");
  if (
    first?.stage !== "run" ||
    first.event !== "started" ||
    last?.stage !== "run" ||
    last.event !== "finished"
  ) {
    reasons.add("run_not_terminal");
  }
  if (reportValue && first && first.executionSha !== reportValue.executionSha)
    reasons.add("execution_sha_mismatch");
  if (reportValue && first && first.at !== reportValue.start) reasons.add("timestamp_outside_run");
  if (reportValue && last && last.at !== reportValue.end) reasons.add("timestamp_outside_run");
  if (reportValue && last?.elapsedMs !== reportValue.elapsedMs) reasons.add("elapsed_mismatch");
  if (reportValue) {
    const startMs = Date.parse(reportValue.start);
    const endMs = Date.parse(reportValue.end);
    elapsedSeconds = reportValue.elapsedMs / 1000;
    if (!reportValue.start.endsWith("Z") || !reportValue.end.endsWith("Z"))
      reasons.add("timestamp_invalid");
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      endMs <= startMs ||
      endMs - startMs !== reportValue.elapsedMs
    )
      reasons.add("elapsed_mismatch");
    if (reportValue.elapsedMs < MIN_ELAPSED_SECONDS * 1000) reasons.add("run_too_short");
    if (reportValue.synthetic) reasons.add("synthetic_run");
    if (reportValue.interruptions !== 0 || rows.some((event) => event.event === "resumed"))
      reasons.add("interrupted_run");
  }

  if (
    !rows.some(
      (event) =>
        ["investigator", "bisector", "fixer", "verifier"].includes(event.stage) &&
        event.event === "completed",
    )
  )
    reasons.add("no_substantive_work");

  const requiredStages = ["investigator", "bisector", "fixer", "verifier", "scribe"];
  const completedStagesByCase = new Map<string, string[]>();
  for (const event of rows) {
    if (event.caseId && event.event === "completed" && event.stage !== "run") {
      const completed = completedStagesByCase.get(event.caseId) ?? [];
      completed.push(event.stage);
      completedStagesByCase.set(event.caseId, completed);
    }
  }
  const hasOrderedFullCase = [...completedStagesByCase.values()].some((completed) => {
    let next = 0;
    for (const stage of completed) {
      if (stage === requiredStages[next]) next++;
      if (next === requiredStages.length) return true;
    }
    return false;
  });
  if (!hasOrderedFullCase) reasons.add("missing_repair_stages");

  if (reportValue) {
    const scribeRows = rows.filter(
      (event) => event.stage === "scribe" && event.event === "completed",
    );
    const cases = reportValue.cases;
    const caseIds = cases.map((item) => item.caseId);
    const scribeIds = scribeRows.map((event) => event.caseId);
    if (
      cases.length === 0 ||
      new Set(caseIds).size !== caseIds.length ||
      caseIds.some((caseId, index) => scribeIds[index] !== caseId) ||
      scribeRows.length !== cases.length ||
      scribeRows.some((event) => event.caseId === null)
    )
      reasons.add("scribe_mismatch");
    if (new Set(caseIds).size !== caseIds.length) reasons.add("case_duplicate");
    const ready = cases.filter((item) => item.decision === "ready_for_review").length;
    if (reportValue.totals.cases !== cases.length || reportValue.totals.ready !== ready)
      reasons.add("totals_mismatch");
  }
  return result(reasons, reportValue, rows.length, elapsedSeconds, largestGap);
}

/** Read sanitized JSONL and JSON exports from disk without modifying either file. */
export function readAudit(eventsFile: string, reportFile: string): RunAudit {
  let eventsText: string;
  let reportText: string;
  try {
    eventsText = readFileSync(eventsFile, "utf8");
    reportText = readFileSync(reportFile, "utf8");
  } catch {
    return result(new Set(["input_unreadable"]), undefined, 0, null, null);
  }
  let rawEvents: unknown;
  let rawReport: unknown;
  try {
    const lines = eventsText.split(/\r?\n/).filter((line) => line.trim().length > 0);
    rawEvents = lines.map((line) => JSON.parse(line));
    rawReport = JSON.parse(reportText);
  } catch {
    return result(new Set(["input_malformed"]), undefined, 0, null, null);
  }
  const parsedEvents = z.array(RunEvent).safeParse(rawEvents);
  if (!parsedEvents.success) return result(new Set(["invalid_events"]), undefined, 0, null, null);
  return auditRun(parsedEvents.data, rawReport);
}
