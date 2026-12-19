import { describe, expect, it } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import type { RegressionCase } from "../../contracts/index.js";
import { freezeQueue, nextCase } from "../src/runtime/queue.js";

const caseA = synthetic("run", "case-a").RegressionCase;
const caseB = synthetic("run", "case-b").RegressionCase;
const caseC = synthetic("run", "case-c").RegressionCase;

const copy = (item: RegressionCase): RegressionCase => ({
  ...item,
  build: [...item.build],
  repro: [...item.repro],
  suite: [...item.suite],
});

describe("freezeQueue", () => {
  it("requires a primary case and validates case manifests", () => {
    expect(() => freezeQueue([])).toThrow();
    expect(() => freezeQueue([{} as RegressionCase])).toThrow();
  });

  it("rejects duplicate IDs within either tier and across tiers with one message", () => {
    for (const [primary, reserve] of [
      [[caseA, caseA], []],
      [[caseA], [caseA]],
      [[caseA], [caseB, caseB]],
    ] as [RegressionCase[], RegressionCase[]][]) {
      expect(() => freezeQueue(primary, reserve)).toThrow("Duplicate case IDs");
    }
  });

  it("returns independent validated copies, including nested command arrays", () => {
    const input = copy(caseA);
    const queue = freezeQueue([input], [caseB]);
    input.build.push("changed");
    expect(queue.primary[0].build).toEqual(caseA.build);
    expect(queue.primary[0]).not.toBe(input);
    expect(queue.primary[0].build).not.toBe(input.build);
    expect(queue.primary[0].repro).not.toBe(input.repro);
    expect(queue.primary[0].suite).not.toBe(input.suite);
    expect(queue.reserve[0]).not.toBe(caseB);
    expect(queue.reserve[0].build).not.toBe(caseB.build);
  });
});

describe("nextCase", () => {
  const queue = freezeQueue([caseA, caseB], [caseC]);

  it("returns primary cases first regardless of budget, then reserve only below target", () => {
    expect(nextCase(queue, [], 99, 0)?.caseId).toBe("case-a");
    expect(nextCase(queue, ["case-a"], 99, 0)?.caseId).toBe("case-b");
    expect(nextCase(queue, ["case-a", "case-b"], 0, 1)?.caseId).toBe("case-c");
    expect(nextCase(queue, ["case-a", "case-b"], 1, 1)).toBeUndefined();
    expect(nextCase(queue, ["case-a", "case-b", "case-c"], 0, 1)).toBeUndefined();
  });

  it("requires completed IDs to be an ordered prefix", () => {
    expect(() => nextCase(queue, ["case-b"], 0, 10)).toThrow(/ordered queue prefix/);
    expect(() => nextCase(queue, ["case-a", "case-c"], 0, 10)).toThrow(/ordered queue prefix/);
    expect(() => nextCase(queue, ["case-a", "case-b", "case-c", "case-a"], 0, 10)).toThrow(
      /ordered queue prefix/,
    );
    expect(() => nextCase(queue, [1] as unknown as string[], 0, 10)).toThrow();
  });

  it("validates queue structure and nonnegative safe integer times", () => {
    expect(() => nextCase({ primary: [], reserve: [] }, [], 0, 1)).toThrow();
    for (const time of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN]) {
      expect(() => nextCase(queue, [], time, 1)).toThrow();
      expect(() => nextCase(queue, [], 0, time)).toThrow();
    }
    expect(() => nextCase(queue, [], 0, "1" as unknown as number)).toThrow();
  });
});
