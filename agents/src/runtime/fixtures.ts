import { synthetic } from "../../../contracts/fixtures/synthetic.js";
import { generateRepair, type RepairDriver } from "./repair.js";
import type { DemoWorkers } from "./workflow.js";

const source = { path: "src/add.js", content: "export const add = (a, b) => a - b;\n" };
const test = { path: "tests/add.test.js", content: 'import { add } from "../src/add.js";\n' };

// Exercise the actual parser, artifact hashes and accounting without invoking a subprocess.
export const fixtureDriver: RepairDriver = {
  id: "offline-add-v1",
  limits: { runMicros: 1, caseMicros: 1, backupMicros: 0, providerMicros: { tirion: 1, omega: 0 } },
  maxMicros: 1,
  invoke: async () => ({
    result: {
      ok: true,
      durationMs: 0,
      text: JSON.stringify({
        source: "export const add = (a, b) => a + b;\n",
        test: `${test.content}import assert from "node:assert/strict";\nassert.equal(add(1, 1), 2);\n`,
      }),
    },
    actualMicros: 0,
  }),
};

export function fixtureWorkers(runId: string): DemoWorkers {
  return {
    investigator: async () => true,
    bisector: async (item) => synthetic(runId, item.caseId).InvestigationResult,
    fixer: (investigation, attempt, feedback, context) =>
      generateRepair({ investigation, attempt, feedback, source, test }, context),
    verifier: async (patch) => ({
      ...synthetic(runId, patch.caseId).VerificationResult,
      attempt: patch.attempt,
    }),
    scribe: async (item, state) => ({
      caseId: item.caseId,
      verdict: state.investigation?.verdict ?? "invalid",
      decision: state.verification?.decision ?? "not_attempted",
      evidenceRefs: state.investigation?.evidenceRefs ?? [],
      risks: [
        "Synthetic data only. No real tests or target analysis.",
        ...(state.patch?.status === "failed" ? [state.patch.reason] : []),
      ],
      nextAction: "Run a real investigation before review.",
    }),
  };
}
