import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MorningReport } from "../../contracts/index.js";

const { runLive, readAudit } = vi.hoisted(() => ({
  runLive: vi.fn(),
  readAudit: vi.fn(),
}));
vi.mock("../src/runtime/live.js", () => ({ runLive }));
vi.mock("../src/evaluation/audit.js", () => ({ readAudit }));

let originalArgv: string[];
let originalExitCode: typeof process.exitCode;
let originalListeners: NodeJS.SignalsListener[][];
const signals = ["SIGINT", "SIGTERM"] as const;

beforeEach(() => {
  originalArgv = process.argv;
  originalExitCode = process.exitCode;
  originalListeners = signals.map((signal) => process.listeners(signal));
  process.exitCode = undefined;
  vi.resetModules();
  runLive.mockReset();
  readAudit.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  process.argv = originalArgv;
  process.exitCode = originalExitCode;
  for (const [index, signal] of signals.entries()) {
    for (const listener of process.listeners(signal)) {
      if (!originalListeners[index].includes(listener)) process.removeListener(signal, listener);
    }
  }
  vi.restoreAllMocks();
});

function cliArgs(...args: string[]): void {
  process.argv = [process.execPath, "cli", ...args];
}

const report = { runId: "live-run", cases: [] } as unknown as MorningReport;

it("invokes a real live run with safe IDs, reserves and minute budget, and prints its report", async () => {
  runLive.mockResolvedValue(report);
  cliArgs(
    "live",
    "live-run",
    "case-one",
    "case-two",
    "--reserve",
    "case-three",
    "case-four",
    "--target-minutes",
    "75",
    "--stop-after",
    "bisector",
  );

  await import("../src/cli/index.js");

  expect(runLive).toHaveBeenCalledWith({
    runId: "live-run",
    caseIds: ["case-one", "case-two"],
    reserveIds: ["case-three", "case-four"],
    targetMs: 4_500_000,
    resume: false,
    stopAfter: "bisector",
    signal: expect.any(AbortSignal),
  });
  expect(console.log).toHaveBeenCalledWith(JSON.stringify(report, null, 2));
});

it("passes resume and forwards a pause without selecting demo workers", async () => {
  runLive.mockResolvedValue(undefined);
  cliArgs("live", "live-run", "case-one", "--resume", "--target-minutes", "1");

  await import("../src/cli/index.js");

  expect(runLive).toHaveBeenCalledWith(
    expect.objectContaining({ resume: true, targetMs: 60_000, caseIds: ["case-one"] }),
  );
  expect(runLive.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining("Paused live run live-run"));
});

it.each([
  ["invalid run ID", ["live", "../escape", "case-one"]],
  ["invalid case ID", ["live", "live-run", "../escape"]],
  ["duplicate case ID", ["live", "live-run", "case-one", "case-one"]],
  ["duplicate reserved ID", ["live", "live-run", "case-one", "--reserve", "case-one"]],
  ["duplicate option", ["live", "live-run", "case-one", "--resume", "--resume"]],
  [
    "duplicate reserve option",
    ["live", "live-run", "case-one", "--reserve", "reserve-a", "--reserve", "reserve-b"],
  ],
  ["unsupported stop stage", ["live", "live-run", "case-one", "--stop-after", "fixer"]],
  ["zero minutes", ["live", "live-run", "case-one", "--target-minutes", "0"]],
  ["oversized minutes", ["live", "live-run", "case-one", "--target-minutes", "10081"]],
  ["missing reserve ID", ["live", "live-run", "case-one", "--reserve"]],
  ["reserve without target", ["live", "live-run", "case-one", "--reserve", "reserve-one"]],
  ["unknown option", ["live", "live-run", "case-one", "--fixture"]],
])("rejects %s before invoking the live runner", async (_label, args) => {
  cliArgs(...args);

  await import("../src/cli/index.js");

  expect(runLive).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(2);
});

it("prints an interrupted status on SIGTERM and removes CLI listeners afterward", async () => {
  let observedSignal: AbortSignal | undefined;
  runLive.mockImplementation(({ signal }: { signal: AbortSignal }) => {
    observedSignal = signal;
    process.emit("SIGTERM");
    return Promise.resolve(undefined);
  });
  cliArgs("live", "live-run", "case-one");

  await import("../src/cli/index.js");

  expect(observedSignal?.aborted).toBe(true);
  expect(console.log).toHaveBeenCalledWith(
    expect.stringContaining("Interrupted live run live-run"),
  );
  expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining("Paused live run"));
  for (const signal of signals) {
    expect(process.listeners(signal)).toEqual(originalListeners[signals.indexOf(signal)]);
  }
});

it("omits stop-after from a safe resume hint", async () => {
  runLive.mockResolvedValue(undefined);
  cliArgs(
    "live",
    "live-run",
    "case-one",
    "--reserve",
    "reserve-one",
    "--target-minutes",
    "20",
    "--stop-after",
    "scribe",
  );

  await import("../src/cli/index.js");

  expect(console.log).toHaveBeenCalledWith(
    "Paused live run live-run; resume with npm start -- live live-run case-one --reserve reserve-one --target-minutes 20 --resume",
  );
});

it("routes deep validation only to the selected case and keeps all history flags in the resume hint", async () => {
  runLive.mockResolvedValue(undefined);
  cliArgs(
    "live",
    "live-run",
    "case-one",
    "case-two",
    "--history-mode",
    "deep",
    "--history-case",
    "case-two",
    "--history-max-revisions",
    "20",
    "--history-budget-minutes",
    "12",
  );
  await import("../src/cli/index.js");

  const { investigationPolicy } = runLive.mock.calls[0][0];
  expect(investigationPolicy({ caseId: "case-one" })).toEqual({ mode: "fast" });
  expect(investigationPolicy({ caseId: "case-two" })).toEqual({
    mode: "deep",
    maxRevisions: 20,
    budgetMs: 720_000,
  });
  expect(console.log).toHaveBeenCalledWith(
    expect.stringContaining(
      "--history-mode deep --history-case case-two --history-max-revisions 20 --history-budget-minutes 12 --resume",
    ),
  );
});

it("audits only the fixed live artifact paths for a validated run ID", async () => {
  readAudit.mockReturnValue({ valid: true });
  cliArgs("audit", "audit-run");

  await import("../src/cli/index.js");

  expect(readAudit).toHaveBeenCalledWith(
    "agents/state/live/audit-run/events.jsonl",
    "agents/state/live/audit-run/reports/audit-run.json",
  );
  expect(console.log).toHaveBeenCalledWith(JSON.stringify({ valid: true }, null, 2));
});

it("does not expose raw audit errors", async () => {
  readAudit.mockImplementation(() => {
    throw new Error("/private/home/secret/raw-stack");
  });
  cliArgs("audit", "audit-run");

  await import("../src/cli/index.js");

  expect(console.error).toHaveBeenCalledWith(
    "Audit failed; verify the private live-run artifacts.",
  );
  expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining("secret"));
  expect(process.exitCode).toBe(1);
});

it("does not expose raw live-run errors", async () => {
  runLive.mockRejectedValue(new Error("private worker output"));
  cliArgs("live", "live-run", "case-one");

  await import("../src/cli/index.js");

  expect(console.error).toHaveBeenCalledWith(
    "Live run failed; inspect private run state before retrying.",
  );
});
