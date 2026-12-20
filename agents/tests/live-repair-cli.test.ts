import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MorningReport } from "../../contracts/index.js";

const { runLive, runVerifiedLive, loadSonarToken } = vi.hoisted(() => ({
  runLive: vi.fn(),
  runVerifiedLive: vi.fn(),
  loadSonarToken: vi.fn(),
}));
vi.mock("../src/runtime/live.js", () => ({ runLive }));
vi.mock("../src/cli/verified.js", () => ({ runVerifiedLive }));
vi.mock("../src/cli/token.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/cli/token.js")>()),
  loadSonarToken,
}));

const FAKE_TOKEN = "fake-token-value-123";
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
  runVerifiedLive.mockReset();
  loadSonarToken.mockReset();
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

const cli = async (...args: string[]) => {
  process.argv = [process.execPath, "cli", ...args];
  await import("../src/cli/index.js");
};

const REPAIR = [
  "--repair",
  "--profile",
  "claude-plan",
  "--model",
  "claude-opus-5",
  "--budget",
  "2000000",
  "--approve-source",
  "case-one",
];
const SONAR = [
  "--sonar-project",
  "khatri-viren_kab-toota-mustache",
  "--sonar-organization",
  "khatri-viren",
  "--sonar-case",
  "case-one",
];
const report = { runId: "live-run", cases: [] } as unknown as MorningReport;

const printed = () =>
  [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.error).mock.calls].flat().join("\n");

it("runs the verified pipeline with the chosen model, budget, approvals and scanner", async () => {
  runVerifiedLive.mockResolvedValue(report);
  loadSonarToken.mockReturnValue(FAKE_TOKEN);
  await cli("live", "live-run", "case-one", "case-two", ...REPAIR, ...SONAR);

  expect(runLive).not.toHaveBeenCalled();
  expect(runVerifiedLive).toHaveBeenCalledWith({
    runId: "live-run",
    caseIds: ["case-one", "case-two"],
    reserveIds: [],
    targetMs: 0,
    resume: false,
    stopAfter: undefined,
    signal: expect.any(AbortSignal),
    repair: {
      profile: "claude-plan",
      model: "claude-opus-5",
      budgetMicros: 2_000_000,
      estimateMicros: 250_000,
      approveSource: ["case-one"],
      sonar: {
        project: "khatri-viren_kab-toota-mustache",
        organization: "khatri-viren",
        cases: ["case-one"],
      },
    },
    token: FAKE_TOKEN,
  });
  expect(console.log).toHaveBeenCalledWith(
    "Private reports: agents/state/live/live-run/reports/live-run.json and agents/state/live/live-run/reports/live-run.md",
  );
  expect(console.log).toHaveBeenCalledWith(JSON.stringify(report, null, 2));
  expect(printed()).not.toContain(FAKE_TOKEN);
});

it("runs without a scanner, never reads a token, and repeats every flag in the resume hint", async () => {
  runVerifiedLive.mockResolvedValue(undefined);
  await cli("live", "live-run", "case-one", ...REPAIR, "--stop-after", "bisector");
  expect(loadSonarToken).not.toHaveBeenCalled();
  expect(runVerifiedLive.mock.calls[0][0]).toMatchObject({
    token: undefined,
    stopAfter: "bisector",
  });
  expect(console.log).toHaveBeenCalledWith(
    `Paused live run live-run; resume with npm start -- live live-run case-one ${REPAIR.slice(0, 7).join(" ")} --estimate 250000 ${REPAIR.slice(7).join(" ")} --resume`,
  );
});

it("passes the opt-in estimate and includes it in the resume command", async () => {
  runVerifiedLive.mockResolvedValue(undefined);
  await cli("live", "live-run", "case-one", ...REPAIR, "--estimate", "250000");
  expect(runVerifiedLive.mock.calls[0][0].repair.estimateMicros).toBe(250_000);
  expect(console.log).toHaveBeenCalledWith(
    expect.stringContaining(
      "--budget 2000000 --estimate 250000 --approve-source case-one --resume",
    ),
  );
});

it("refuses sonar flags without a token before running anything", async () => {
  loadSonarToken.mockReturnValue(undefined);
  await cli("live", "live-run", "case-one", ...REPAIR, ...SONAR);
  expect(runVerifiedLive).not.toHaveBeenCalled();
  expect(runLive).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(2);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining("SONAR_TOKEN"));
});

const without = (flag: string, count = 2) => {
  const at = REPAIR.indexOf(flag);
  return [...REPAIR.slice(0, at), ...REPAIR.slice(at + count)];
};

it.each([
  ["repair flags without --repair", ["--profile", "claude-plan"]],
  ["approval without --repair", ["--approve-source", "case-one"]],
  ["no profile", without("--profile")],
  ["no model", without("--model")],
  ["no budget", without("--budget")],
  ["no approval", without("--approve-source")],
  ["unknown profile", [...without("--profile"), "--profile", "openai"]],
  ["model outside the allowlist", [...without("--model"), "--model", "gpt-6-luna"]],
  ["zero budget", [...without("--budget"), "--budget", "0"]],
  ["one-micro budget", [...without("--budget"), "--budget", "1"]],
  ["estimate without repair", ["--estimate", "250000"]],
  ["missing estimate value", [...REPAIR, "--estimate"]],
  ["zero estimate", [...REPAIR, "--estimate", "0"]],
  ["fractional estimate", [...REPAIR, "--estimate", "1.5"]],
  ["negative estimate", [...REPAIR, "--estimate", "-1"]],
  ["exponential estimate", [...REPAIR, "--estimate", "1e5"]],
  ["estimate above budget", [...REPAIR, "--estimate", "2000001"]],
  ["duplicate estimate", [...REPAIR, "--estimate", "1", "--estimate", "1"]],
  ["unqueued approval", [...REPAIR, "--approve-source", "case-nine"]],
  ["duplicate approval", [...REPAIR, "--approve-source", "case-one"]],
  ["duplicate model", [...REPAIR, "--model", "claude-opus-5"]],
  ["project without organization", [...REPAIR, SONAR[0], SONAR[1], SONAR[4], SONAR[5]]],
  ["organization without project", [...REPAIR, SONAR[2], SONAR[3], SONAR[4], SONAR[5]]],
  ["project and organization without a selected case", [...REPAIR, ...SONAR.slice(0, 4)]],
  ["selected case without project", [...REPAIR, SONAR[4], SONAR[5]]],
  [
    "selected case that is not approved",
    [...REPAIR, ...SONAR.slice(0, 4), "--sonar-case", "case-two"],
  ],
  ["duplicate selected case", [...REPAIR, ...SONAR, "--sonar-case", "case-one"]],
  [
    "selected case that is not queued",
    [...REPAIR, ...SONAR.slice(0, 4), "--sonar-case", "case-nine"],
  ],
  ["selected case without --repair", [...SONAR]],
  [
    "another destination project",
    [...REPAIR, "--sonar-project", "khatri-viren_other", ...SONAR.slice(2)],
  ],
  ["product project", [...REPAIR, "--sonar-project", "khatri-viren_kab-toota", ...SONAR.slice(2)]],
  [
    "product subproject",
    [...REPAIR, "--sonar-project", "khatri-viren_kab-toota:web", ...SONAR.slice(2)],
  ],
])("rejects %s", async (_label, flags) => {
  loadSonarToken.mockReturnValue(FAKE_TOKEN);
  await cli("live", "live-run", "case-one", ...flags);
  expect(runVerifiedLive).not.toHaveBeenCalled();
  expect(runLive).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(2);
});

it("repeats every selected case in the resume hint", async () => {
  runVerifiedLive.mockResolvedValue(undefined);
  loadSonarToken.mockReturnValue(FAKE_TOKEN);
  const two = ["--approve-source", "case-two"];
  await cli(
    "live",
    "live-run",
    "case-one",
    "case-two",
    ...REPAIR,
    ...two,
    ...SONAR,
    "--sonar-case",
    "case-two",
  );
  expect(runVerifiedLive.mock.calls[0][0].repair.sonar.cases).toEqual(["case-one", "case-two"]);
  expect(console.log).toHaveBeenCalledWith(
    expect.stringContaining(
      "--sonar-organization khatri-viren --sonar-case case-one --sonar-case case-two --resume",
    ),
  );
});

it("never scans, selects or reads a token without the sonar flags", async () => {
  runVerifiedLive.mockResolvedValue(undefined);
  await cli("live", "live-run-2", "case-one", ...REPAIR);
  expect(runVerifiedLive.mock.calls[0][0].repair.sonar).toBeUndefined();
  expect(loadSonarToken).not.toHaveBeenCalled();
});

it("accepts an approval from the reserve", async () => {
  runVerifiedLive.mockResolvedValue(report);
  const flags = [...without("--approve-source"), "--approve-source", "spare"];
  await cli(
    "live",
    "live-run",
    "case-one",
    "--reserve",
    "spare",
    "--target-minutes",
    "5",
    ...flags,
  );
  expect(runVerifiedLive.mock.calls[0][0].repair.approveSource).toEqual(["spare"]);
});

it("does not expose raw verified-run errors", async () => {
  runVerifiedLive.mockRejectedValue(new Error(`private ${FAKE_TOKEN}`));
  await cli("live", "live-run", "case-one", ...REPAIR);
  expect(console.error).toHaveBeenCalledWith(
    "Live run failed; inspect private run state before retrying.",
  );
  expect(printed()).not.toContain(FAKE_TOKEN);
  expect(process.exitCode).toBe(1);
});

it("parses SONAR_TOKEN from dotenv text, stripping one pair of double quotes", async () => {
  const { parseEnvToken, loadSonarToken: load } =
    await vi.importActual<typeof import("../src/cli/token.js")>("../src/cli/token.js");
  expect(parseEnvToken('OTHER=1\nSONAR_TOKEN="abc123"\nNEXT=2\n')).toBe("abc123");
  expect(parseEnvToken("SONAR_TOKEN=plain\r\n")).toBe("plain");
  expect(parseEnvToken('SONAR_TOKEN=""quoted""')).toBe('"quoted"');
  expect(parseEnvToken("export SONAR_TOKEN = spaced ")).toBe("spaced");
  expect(parseEnvToken("SONAR_TOKENS=no\n# SONAR_TOKEN=comment\nX_SONAR_TOKEN=no")).toBeUndefined();
  expect(parseEnvToken('SONAR_TOKEN=""')).toBeUndefined();

  const dir = mkdtempSync(join(tmpdir(), "kab-token-"));
  try {
    const file = join(dir, ".env");
    writeFileSync(file, 'SONAR_TOKEN="from-file"\n');
    expect(load({}, file)).toBe("from-file");
    expect(load({ SONAR_TOKEN: "from-env" }, file)).toBe("from-env");
    expect(load({}, join(dir, "missing"))).toBeUndefined();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
