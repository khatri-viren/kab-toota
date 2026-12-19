import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFrozen } from "../src/evaluation/freeze.js";
import { gitExecutable } from "../src/git/command.js";
import { type Engine, createEngine } from "../src/investigator/engine.js";
import { manifestFor, sha } from "./support/investigation.js";

// Exercise both actual entry points without running a sandbox or a target repository.
vi.mock("../src/investigator/engine.js", () => ({ createEngine: vi.fn() }));

const signals = ["SIGINT", "SIGTERM"] as const;
const manifest = manifestFor([sha(1), sha(2)]);
const runId = "cli-evidence";
const investigation: Awaited<ReturnType<Engine["investigate"]>> = {
  reason: "Fixture endpoints and parent verified",
  result: {
    schemaVersion: 1,
    runId,
    caseId: manifest.caseId,
    good: manifest.good,
    bad: manifest.bad,
    verdict: "identified",
    culprit: manifest.bad,
    parent: manifest.good,
    candidates: [],
    probes: [],
    durationMs: 10,
    evidenceRefs: [],
  },
};

let root: string;
let originalArgv: string[];
let originalExitCode: typeof process.exitCode;
let originalListeners: NodeJS.SignalsListener[][];

beforeEach(() => {
  const stateRoot = resolve("agents/state");
  mkdirSync(stateRoot, { recursive: true });
  root = mkdtempSync(join(stateRoot, "cli-test-"));
  originalArgv = process.argv;
  originalExitCode = process.exitCode;
  originalListeners = signals.map((signal) => process.listeners(signal));
  vi.resetModules();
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
  rmSync(root, { recursive: true, force: true });
});

function cliArgs(...args: string[]): void {
  process.argv = [process.execPath, "fixture-cli", ...args];
}

it("freezes a saved result under the selected state directory and records the current Git SHA", async () => {
  const stateDir = join(root, "state");
  const resultsDir = join(stateDir, "results", runId);
  const frozenFile = join(root, "frozen.json");
  mkdirSync(resultsDir, { recursive: true });
  writeFileSync(join(resultsDir, `${manifest.caseId}.json`), JSON.stringify(investigation));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  cliArgs("freeze", runId, frozenFile, "--state", stateDir, "--demo", manifest.caseId);

  await import("../src/evaluation/main.js");

  const expectedSha = execFileSync(gitExecutable(), ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  expect(readFrozen(frozenFile)).toMatchObject({
    runId,
    executionSha: expectedSha,
    predictions: [{ ...investigation.result, repair: null, costMicros: 0, demo: true }],
  });
  expect(log).toHaveBeenCalledTimes(1);
});

it("loads a local manifest and writes the investigation result to the selected state directory", async () => {
  const casesDir = join(root, "cases");
  const stateDir = join(root, "state");
  mkdirSync(casesDir);
  writeFileSync(join(casesDir, `${manifest.caseId}.json`), JSON.stringify(manifest));
  const investigate = vi.fn<Engine["investigate"]>().mockResolvedValue(investigation);
  vi.mocked(createEngine).mockResolvedValue({
    investigate,
    investigator: vi.fn(),
    bisector: vi.fn(),
  });
  const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  cliArgs("run", manifest.caseId, "--run", runId, "--cases", casesDir, "--state", stateDir);

  await import("../src/investigator/main.js");
  const text = `${JSON.stringify(investigation, null, 2)}\n`;
  await vi.waitFor(() => expect(stdout).toHaveBeenCalledWith(text));

  expect(createEngine).toHaveBeenCalledWith(expect.objectContaining({ runId, stateDir }));
  expect(investigate).toHaveBeenCalledWith(manifest);
  const saved = join(stateDir, "results", runId, `${manifest.caseId}.json`);
  expect(JSON.parse(readFileSync(saved, "utf8"))).toEqual(investigation);
});
