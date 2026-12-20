import { describe, expect, it } from "vitest";
import { historyArgs, parseHistoryFlags } from "../src/cli/history.js";

const deep = ["--history-mode", "deep"];
const cases = ["main-case", "reserve-case"];

describe("live history selection", () => {
  it("keeps fast mode by default and allows only an explicit single-case shorthand", () => {
    expect(parseHistoryFlags([], cases)).toBeUndefined();
    expect(parseHistoryFlags(["--history-mode", "fast"], cases)).toBeUndefined();
    expect(parseHistoryFlags(deep, cases)).toBeNull();
    expect(parseHistoryFlags(deep, [cases[0]])).toEqual({
      caseIds: [cases[0]],
      maxRevisions: 120,
      budgetMs: 65 * 60_000,
    });
  });

  it("reconstructs an equivalent resume configuration with selected primary and reserve cases", () => {
    const input = [
      ...deep,
      "--history-case",
      cases[1],
      "--history-case",
      cases[0],
      "--history-budget-minutes",
      "20",
      "--history-max-revisions",
      "32",
    ];
    const selection = parseHistoryFlags(input, cases);
    expect(selection).toEqual({ caseIds: cases, maxRevisions: 32, budgetMs: 20 * 60_000 });
    if (!selection) throw new Error("Expected a deep selection");
    expect(parseHistoryFlags(historyArgs(selection), cases)).toEqual(selection);
  });

  it.each([
    [...deep, "--history-case", "unknown"],
    [...deep, "--history-case", cases[0], "--history-case", cases[0]],
    [...deep, "--history-max-revisions", "121"],
    [...deep, "--history-budget-minutes", "66"],
    [...deep, "--history-max-revisions", "1"],
    [...deep, "--history-budget-minutes"],
    [...deep, "--history-mode", "deep"],
    ["--history-case", cases[0]],
    ["--history-mode", "fast", "--history-budget-minutes", "2"],
  ])("rejects an invalid history selection: %s", (...input) => {
    expect(parseHistoryFlags(input, [cases[0]])).toBeNull();
  });
});
