import { synthetic } from "../../../contracts/fixtures/synthetic.js";
import { generateRepair, type RepairDriver } from "./repair.js";
import { verifyWithProgress } from "./verification.js";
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
        source: [{ find: "a - b", replace: "a + b" }],
        test: [
          {
            find: test.content,
            replace: `${test.content}import assert from "node:assert/strict";\nassert.equal(add(1, 1), 2);\n`,
          },
        ],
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
      generateRepair(
        { investigation, attempt, feedback, source, test, failureSignature: "REPRO_ADD_UNCHANGED" },
        context,
      ),
    verifier: (patch, context) =>
      verifyWithProgress(
        patch,
        context,
        {
          id: "fixture-verification",
          plan: () => ({
            source: source.path,
            test: test.path,
            project: "fixture",
            candidate: null,
          }),
          execute: async (_, request) => ({
            ...(request.step === "red"
              ? ({ status: "failed", kind: "expected" } as const)
              : ({ status: "passed" } as const)),
            evidenceRefs: [`synthetic-${request.step}`],
            diffSha256: [...request.diffSha256],
          }),
          lookup: async () => null,
          poll: async () => null,
        },
        true,
      ),
  };
}
