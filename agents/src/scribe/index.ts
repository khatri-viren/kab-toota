import {
  type HistoryCoverage,
  InvestigationResult,
  MorningReport,
  PatchProposal,
  type RegressionCase,
  type RunEvent,
  VerificationResult,
} from "../../../contracts/index.js";
import { target } from "../integrations/sonar/index.js";
import { patchDigest } from "../verifier/index.js";

type Outcome = MorningReport["cases"][number];
interface Evidence {
  investigation?: InvestigationResult;
  patch?: PatchProposal;
  verification?: VerificationResult;
  usageUnresolved?: boolean;
}
const actions = {
  ready_for_review: "Review the implementation and regression test before merging.",
  needs_work: "Correct the failed checks and repeat independent verification.",
  unverified: "Obtain missing test or target analysis evidence before review.",
  not_attempted: "Resolve investigation or generation blockers before retrying.",
};
const historyBlockedAction =
  "No repair was attempted: the history is contradictory or could not be fully judged. Review the transitions and untested gaps, then narrow the interval or raise the deep limits.";
const diagnosisOnlyAction =
  "Diagnosis only: the regression boundary is identified, but no repair or verification was completed, so there is no reviewable patch. Generate a repair and run verification next.";

const stopNotes = {
  revision_cap: "Deep investigation stopped at its revision cap.",
  time_budget: "Deep investigation stopped at its time budget.",
  case_deadline: "Deep investigation stopped at the case deadline.",
};

/** Counts only. Coverage is never described as complete unless every revision was judged. */
function historyRisks(history: HistoryCoverage): string[] {
  const risks: string[] = [];
  if (history.stopped in stopNotes)
    risks.push(stopNotes[history.stopped as keyof typeof stopNotes]);
  if (!history.exhaustive)
    risks.push(
      `History coverage is partial: ${history.tested} of ${history.revisions} revisions tested, ${history.untested} untested.`,
    );
  if (history.skipped + history.errored > 0)
    risks.push(
      `${history.skipped + history.errored} revisions could not be judged (skipped or errored).`,
    );
  const breaks = history.transitions.filter((t) => t.direction === "break").length;
  if (breaks > 1 || history.transitions.length > breaks)
    risks.push("Contradictory history: the failure appears in more than one interval.");
  const uncertain = history.transitions.filter((t) => !t.adjacent).length;
  if (uncertain > 0)
    risks.push(
      `${uncertain} transitions are not between adjacent revisions: the exact commit is uncertain.`,
    );
  return risks;
}

function safeSkipReason(
  reason: string,
): "build_failed" | "timeout" | "missing_dependency" | "unrelated_failure" | "unclassified" {
  // These anchored forms are emitted by the ledger. Ignore detail values and trial suffixes.
  const ledgerReason = reason.replace(/ \(run [1-9][0-9]*\)$/, "");
  // Workers that already emit a safe code keep it.
  if (/^(?:build_failed|timeout|missing_dependency|unrelated_failure)$/.test(ledgerReason))
    return ledgerReason as "build_failed" | "timeout" | "missing_dependency" | "unrelated_failure";
  if (/^Build failed \(.+\)$/.test(ledgerReason)) return "build_failed";
  if (/^(?:build|repro) timed out$/.test(ledgerReason)) return "timeout";
  if (/^Repro could not start \(exit 12[5-7]\)$/.test(ledgerReason)) return "missing_dependency";
  if (
    /^Repro failed \(exit [1-9][0-9]*\) without the expected signature(?:; output was truncated)?$/.test(
      ledgerReason,
    )
  )
    return "unrelated_failure";
  return "unclassified";
}
// Only known controller codes may cross the boundary. Never propagate arbitrary failure prose.
const reasonCode =
  /^(?:invalid_repair_input|cancelled_or_expired|usage_unresolved|invalid_proposal|invalid_proposal_(?:format|path|size|edit_count|edit_shape|edit_match|content|unchanged)|budget_(?:overrun|overflow|run_limit|provider_limit|case_limit|invalid_limits|invalid_amount|invalid_state|invalid_call)|tirion_(?:transient|timeout|aborted|invalid_request|spawn_error|nonzero_exit|output_too_large|invalid_output|usage_limit))$/;

export function describeCase(
  runId: string,
  item: RegressionCase,
  input: Evidence,
  synthetic: boolean,
): Outcome {
  const investigation = input.investigation && InvestigationResult.parse(input.investigation);
  const patch = input.patch && PatchProposal.parse(input.patch);
  const verification = input.verification && VerificationResult.parse(input.verification);
  for (const row of [investigation, patch, verification]) {
    if (row && (row.runId !== runId || row.caseId !== item.caseId))
      throw new Error("Unrelated case evidence");
  }
  if (
    (investigation && (investigation.good !== item.good || investigation.bad !== item.bad)) ||
    (patch && (patch.base !== item.bad || investigation?.verdict !== "identified")) ||
    (verification && (patch?.status !== "proposed" || verification.attempt !== patch.attempt))
  ) {
    throw new Error("Mismatched case evidence");
  }
  const proposal = patch?.status === "proposed" ? patch : null;
  const scan = verification?.scan ?? null;
  if (
    scan &&
    (!proposal ||
      scan.base !== item.bad ||
      scan.candidate === item.bad ||
      scan.patchDigest !== patchDigest(proposal) ||
      !target.shape.project.safeParse(scan.project).success)
  ) {
    throw new Error("Unrelated analysis");
  }
  const decision = verification?.decision ?? "not_attempted";
  const diagnosisOnly =
    !synthetic && investigation?.verdict === "identified" && !proposal && !verification;
  if (
    decision === "ready_for_review" &&
    (synthetic ||
      scan?.gate !== "pass" ||
      !verification?.evidenceRefs.length ||
      !verification.baseline ||
      verification.baseline === "not_run" ||
      verification.before !== "fail" ||
      [verification.after, verification.repro, verification.suite].some(
        (result) => result !== "pass",
      ))
  ) {
    throw new Error("Missing review evidence");
  }
  const risks: string[] = [];
  if (synthetic) risks.push("Synthetic data only. No real tests or target analysis.");
  if (investigation?.verdict !== "identified") risks.push("No confirmed regression boundary.");
  const history = investigation?.history;
  if (history) risks.push(...historyRisks(history));
  if (verification?.baseline === "fail")
    risks.push("The original suite had pre-existing failures.");
  if (proposal && !scan) {
    if (!verification || verification.baseline === "not_run")
      risks.push("Baseline or artifact verification incomplete.");
    else if (verification.before !== "fail")
      risks.push("The regression test did not establish the expected failure.");
    else if (verification.after !== "pass")
      risks.push("The frozen test did not pass with the implementation.");
    else if (verification.repro !== "pass")
      risks.push("The independent reproduction did not pass.");
    else if (verification.suite !== "pass") risks.push("The full suite did not pass.");
    risks.push("No matching target analysis.");
  }
  if (scan?.gate === "fail") risks.push("Target quality gate failed.");
  if (patch?.status === "failed") {
    risks.push(reasonCode.test(patch.reason) ? patch.reason : "Repair generation failed.");
    if (patch.reasonCode && reasonCode.test(patch.reasonCode)) risks.push(patch.reasonCode);
  }
  if (input.usageUnresolved) risks.push("usage_unresolved");
  return MorningReport.shape.cases.element.parse({
    caseId: item.caseId,
    verdict: investigation?.verdict ?? "invalid",
    decision,
    risks,
    nextAction: synthetic
      ? "Run a real investigation before review."
      : diagnosisOnly
        ? diagnosisOnlyAction
        : investigation?.history && investigation.verdict !== "identified"
          ? historyBlockedAction
          : actions[decision],
    evidenceRefs: [
      ...new Set([...(investigation?.evidenceRefs ?? []), ...(verification?.evidenceRefs ?? [])]),
    ],
    evidence: {
      good: item.good,
      bad: item.bad,
      culprit: investigation?.culprit ?? null,
      parent: investigation?.parent ?? null,
      candidates: investigation?.candidates ?? [],
      probes:
        investigation?.probes.map(({ commit, result, reason }) => {
          if (result !== "skip") return { commit, result };
          return { commit, result, skipReason: safeSkipReason(reason) };
        }) ?? [],
      investigationMs: investigation?.durationMs ?? null,
      ...(investigation?.history ? { history: investigation.history } : {}),
      patch: proposal && {
        attempt: proposal.attempt,
        test: proposal.test,
        implementation: proposal.implementation,
      },
      checks: verification
        ? {
            baseline: verification.baseline,
            before: verification.before,
            after: verification.after,
            repro: verification.repro,
            suite: verification.suite,
          }
        : null,
      scan,
    },
  });
}

/** Only committed, terminal runs may be projected. Never infer success from missing rows. */
export function reconcile(report: MorningReport, events: readonly RunEvent[]) {
  const first = events[0];
  const last = events.at(-1);
  const completed = events.filter((e) => e.stage === "scribe" && e.event === "completed");
  const ready = report.cases.filter((c) => c.decision === "ready_for_review").length;
  if (
    first?.event !== "started" ||
    first.stage !== "run" ||
    first.executionSha !== report.executionSha ||
    first.at !== report.start ||
    last?.event !== "finished" ||
    last.stage !== "run" ||
    last.elapsedMs !== report.elapsedMs ||
    Date.parse(report.end) - Date.parse(report.start) !== report.elapsedMs ||
    events.some(
      (e, i) => e.runId !== report.runId || e.seq !== i + 1 || e.synthetic !== report.synthetic,
    ) ||
    report.interruptions !== events.filter((e) => e.event === "resumed").length ||
    ready !== report.totals.ready ||
    (report.synthetic && ready > 0) ||
    report.totals.cases !== report.cases.length ||
    completed.length !== report.cases.length ||
    new Set(report.cases.map((c) => c.caseId)).size !== report.cases.length ||
    report.cases.some((c, i) => completed[i].caseId !== c.caseId)
  ) {
    throw new Error("Report does not match committed events");
  }
  if (
    /\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|AKIA|squ_|sqp_|sqa_)[a-zA-Z0-9_-]{12,}/.test(
      JSON.stringify(report),
    )
  ) {
    throw new Error("Potential secret in report identifiers");
  }
}
