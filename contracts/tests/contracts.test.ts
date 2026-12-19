import { describe, expect, it } from "vitest";
import { synthetic } from "../fixtures/synthetic.js";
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
