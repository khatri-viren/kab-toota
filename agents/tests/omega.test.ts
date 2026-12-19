import { describe, expect, it } from "vitest";
import { runSteps } from "../src/runtime/omega.js";

describe("runSteps", () => {
  it("accepts an empty list", async () => {
    await expect(runSteps([])).resolves.toBeUndefined();
  });

  it("runs steps once each, in order, sharing closed-over state", async () => {
    const calls: string[] = [];
    const state = { n: 0 };
    await runSteps([
      { id: "a", run: async () => void calls.push("a") },
      {
        id: "b",
        run: async () => {
          await new Promise((r) => setTimeout(r, 5));
          calls.push("b");
          state.n += 1;
        },
      },
      {
        id: "skip",
        run: async () => {
          if (state.n > 0) return; // skip by returning early
          calls.push("skip-ran");
        },
      },
      { id: "c", run: async () => void calls.push("c") },
    ]);
    expect(calls).toEqual(["a", "b", "c"]);
  });

  it("stops after the first error and rethrows the original error without retrying", async () => {
    const boom = new TypeError("boom");
    const calls: string[] = [];
    const failing = async () => {
      calls.push("fail");
      throw boom;
    };
    await expect(
      runSteps([
        { id: "a", run: async () => void calls.push("a") },
        { id: "fail", run: failing },
        { id: "never", run: async () => void calls.push("never") },
      ]),
    ).rejects.toBe(boom);
    expect(calls).toEqual(["a", "fail"]);
  });

  it("calls each step once per invocation across invocations", async () => {
    let count = 0;
    const steps = [
      {
        id: "only",
        run: async () => {
          count += 1;
        },
      },
    ];
    await runSteps(steps);
    expect(count).toBe(1);
    await runSteps(steps);
    expect(count).toBe(2);
  });

  it("rejects duplicate or empty ids before running anything", async () => {
    let count = 0;
    const run = async () => {
      count += 1;
    };
    await expect(
      runSteps([
        { id: "x", run },
        { id: "x", run },
      ]),
    ).rejects.toThrow(/duplicate/);
    await expect(runSteps([{ id: "", run }])).rejects.toThrow(/empty/);
    expect(count).toBe(0);
  });
});
