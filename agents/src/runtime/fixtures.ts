import { synthetic } from "../../../contracts/fixtures/synthetic.js";
import type { DemoWorkers } from "./workflow.js";

export function fixtureWorkers(runId: string): DemoWorkers {
  return {
    investigator: async () => true,
    bisector: async (item) => synthetic(runId, item.caseId).InvestigationResult,
    fixer: async (result, attempt) => ({
      ...synthetic(runId, result.caseId).PatchProposal,
      attempt,
    }),
    verifier: async (patch) => ({
      ...synthetic(runId, patch.caseId).VerificationResult,
      attempt: patch.attempt,
    }),
    scribe: async (item, state) => ({
      caseId: item.caseId,
      verdict: state.investigation?.verdict ?? "invalid",
      decision: state.verification?.decision ?? "not_attempted",
      evidenceRefs: state.investigation?.evidenceRefs ?? [],
      risks: ["Synthetic data only. No real tests or target analysis."],
      nextAction: "Run a real investigation before review.",
    }),
  };
}
