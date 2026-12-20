import { describe, expect, it } from "vitest";
import { synthetic, syntheticRetryFeedback } from "../fixtures/synthetic.js";
import { contracts } from "../index.js";

const fixtures = synthetic("unit");
describe("v1 handoffs", () => {
  for (const [name, schema] of Object.entries(contracts)) {
    it(`${name} accepts its fixture and rejects incompatible or extra fields`, () => {
      const value = fixtures[name as keyof typeof fixtures];
      expect(schema.parse(value)).toEqual(value);
      expect(schema.safeParse({ ...value, schemaVersion: 2 }).success).toBe(false);
      expect(schema.safeParse({ ...value, answerKey: "private" }).success).toBe(false);
      expect(schema.toJSONSchema()).toHaveProperty("$schema");
    });
  }
  it("allows older outcomes but not unfiltered evidence or invalid check results", () => {
    const report = fixtures.MorningReport;
    const entry = report.cases[0];
    const accepts = (evidence: unknown) =>
      contracts.MorningReport.safeParse({ ...report, cases: [{ ...entry, evidence }] }).success;
    expect(accepts(undefined)).toBe(true);
    expect(accepts({ ...entry.evidence, probes: fixtures.InvestigationResult.probes })).toBe(false);
    expect(accepts({ ...entry.evidence, stdout: "private" })).toBe(false);
    expect(
      contracts.VerificationResult.safeParse({ ...fixtures.VerificationResult, baseline: "ok" })
        .success,
    ).toBe(false);
  });
  it("bounds verifier feedback to the retry excerpt budget", () => {
    expect(
      contracts.VerificationResult.safeParse({
        ...fixtures.VerificationResult,
        feedback: syntheticRetryFeedback,
      }).success,
    ).toBe(true);
    const feedback = "x".repeat(2048);
    expect(
      contracts.VerificationResult.safeParse({ ...fixtures.VerificationResult, feedback }).success,
    ).toBe(true);
    expect(
      contracts.VerificationResult.safeParse({
        ...fixtures.VerificationResult,
        feedback: `${feedback}x`,
      }).success,
    ).toBe(false);
  });
  it("rejects shell strings, unsafe identifiers and missing evidence", () => {
    expect(
      contracts.RegressionCase.safeParse({ ...fixtures.RegressionCase, repro: "npm test" }).success,
    ).toBe(false);
    expect(contracts.RunEvent.safeParse({ ...fixtures.RunEvent, runId: "../state" }).success).toBe(
      false,
    );
    expect(
      contracts.PatchProposal.safeParse({ ...fixtures.PatchProposal, test: null }).success,
    ).toBe(false);
  });
});
