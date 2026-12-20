// Offline: real manifests, Git mirrors, engine, bisector, B1 `loadRepairFiles`, `generateRepair`,
// journal and Scribe. Only the sandbox, the model driver and the scanner are scripted test seams.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MorningReport, RegressionCase } from "../../contracts/index.js";
import { fixtureDriver } from "../src/runtime/fixtures.js";
import {
  investigationWorkers,
  type LiveVerifiedEnvironment,
  type LiveVerifiedOptions,
  type ProposalDiffLookup,
  runLiveVerified,
} from "../src/runtime/live.js";
import type { RepairDriver } from "../src/runtime/repair.js";
import { createLiveServices } from "../src/runtime/services.js";
import type { VerificationServices } from "../src/runtime/verification.js";
import { FakeExecutor, manifestFor, type Outcome } from "./support/investigation.js";
import { createRepository } from "./support/repository.js";

const runId = "live-verified";
const SOURCE = "src/calc.js";
const TEST = "tests/calc.test.js";
const FAILURE_SIGNATURE = "REPRO_CLEAR_UNCHANGED";
const TEST_BODY = 'import { calc } from "../src/calc.js";\ncalc();\n';
const LATER = "LATER_COMMIT_ANSWER";

let root: string;
let casesDir: string;
let stateDir: string;
const manifests = new Map<string, RegressionCase>();
const mirrors = new Map<string, string>();
const byCommit = new Map<string, Outcome>();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kab-live-repair-"));
  casesDir = join(root, "cases");
  stateDir = join(root, "runtime");
  mkdirSync(casesDir);
  manifests.clear();
  mirrors.clear();
  byCommit.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const outcomes = (length: number, culprit: number, skipped: Record<number, Outcome> = {}) =>
  Array.from({ length }, (_, i): Outcome => skipped[i] ?? (i >= culprit ? "fail" : "pass"));

/** One commit per outcome, plus a later commit past `bad` that the Fixer must never see. */
function addCase(caseId: string, list: Outcome[]) {
  const source = join(root, "source", caseId);
  const files = list.map((_, i) => ({
    [SOURCE]: `export const calc = () => ${i}; // ${caseId}\n`,
    [TEST]: TEST_BODY,
  }));
  files.push({ [SOURCE]: `// ${LATER}\n`, [TEST]: TEST_BODY });
  const all = createRepository(source, files);
  const commits = all.slice(0, -1);
  const mirror = join(root, "mirrors", `${caseId}.git`);
  execFileSync("git", ["clone", "--bare", "--quiet", source, mirror], {
    env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });
  const manifest = {
    ...manifestFor(commits),
    caseId,
    repository: "test-adapter",
    timeoutMs: 30_000,
  };
  writeFileSync(join(casesDir, `${caseId}.json`), JSON.stringify(manifest));
  for (const [i, outcome] of list.entries()) byCommit.set(commits[i], outcome);
  manifests.set(caseId, manifest);
  mirrors.set(caseId, mirror);
  return { commits, manifest };
}

function newFake() {
  return new FakeExecutor((commit) => byCommit.get(commit) ?? "pass");
}

function driverFor(): RepairDriver & { invoke: ReturnType<typeof vi.fn> } {
  return {
    id: "test-adapter",
    limits: {
      runMicros: 10,
      caseMicros: 10,
      backupMicros: 0,
      providerMicros: { tirion: 10, omega: 0 },
    },
    maxMicros: 1,
    invoke: vi.fn(async (prompt: string) => ({
      result: {
        ok: true as const,
        durationMs: 0,
        text: JSON.stringify({
          // The files come last in the prompt, after the culprit's diff.
          source: [
            {
              find: [...prompt.matchAll(/export const calc = \(\) => \d+; \/\/ [\w-]+/g)].at(
                -1,
              )?.[0],
              replace: "export const calc = () => 42;",
            },
          ],
          test: [
            {
              find: "calc();\n",
              replace: 'calc();\nif (calc() !== 42) throw new Error("expected 42");\n',
            },
          ],
        }),
      },
      actualMicros: 0,
    })),
  };
}

type Services = VerificationServices & {
  execute: ReturnType<typeof vi.fn>;
  lookup: ReturnType<typeof vi.fn>;
  poll: ReturnType<typeof vi.fn>;
};

function servicesFor(gate: "pass" | "fail" = "pass"): Services {
  return {
    id: "test-isolation",
    plan: () => ({
      source: SOURCE,
      test: TEST,
      project: "test-project",
      candidate: "4".repeat(40),
    }),
    execute: vi.fn(async (_item, request) => ({
      ...(request.step === "red"
        ? ({ status: "failed", kind: "expected" } as const)
        : ({ status: "passed" } as const)),
      evidenceRefs: [`ev-${request.step}`],
      diffSha256: [...request.diffSha256],
    })),
    lookup: vi.fn(async (expected) => ({ ...expected, taskId: "task-1" })),
    poll: vi.fn(async (expected) => ({
      scan: { ...expected, analysisId: "analysis", gate },
      failedMetrics: gate === "fail" ? ["new_coverage"] : [],
    })),
  };
}

function environment(
  fake: FakeExecutor,
  extra: Partial<LiveVerifiedEnvironment> = {},
): LiveVerifiedEnvironment {
  return {
    casesDir,
    stateDir,
    executionSha: "a".repeat(40),
    mirror: (item) => mirrors.get(item.caseId) as string,
    workers: investigationWorkers({
      runId,
      stateDir: join(root, "engine"),
      repository: (item) => mirrors.get(item.caseId) as string,
      createExecutor: async () => Object.assign(fake, { reapOrphans: async () => 0 }),
    }),
    ...extra,
  };
}

function options(
  caseIds: string[],
  driver: RepairDriver,
  services: VerificationServices,
  extra: Partial<LiveVerifiedOptions> = {},
): LiveVerifiedOptions {
  return {
    runId,
    caseIds,
    reserveIds: [],
    targetMs: 0,
    resume: false,
    signal: new AbortController().signal,
    driver,
    services,
    repairPaths: Object.fromEntries(caseIds.map((c) => [c, { source: SOURCE, test: TEST, failureSignature: FAILURE_SIGNATURE }])),
    ...extra,
  };
}

function savedReport(): MorningReport {
  return JSON.parse(readFileSync(join(stateDir, runId, "reports", `${runId}.json`), "utf8"));
}

describe("verified live run", () => {
  it("certifies a proven regression from the approved files at bad, and nothing later", async () => {
    const { commits } = addCase("clear", outcomes(8, 5));
    const driver = driverFor();
    const services = servicesFor();
    const report = await runLiveVerified(
      options(["clear"], driver, services),
      environment(newFake()),
    );

    expect(report).toMatchObject({ synthetic: false, totals: { cases: 1, ready: 1 } });
    expect(report?.cases[0]).toMatchObject({
      verdict: "identified",
      decision: "ready_for_review",
      evidence: { culprit: commits[5], scan: { gate: "pass", analysisId: "analysis" } },
    });
    expect(driver.invoke).toHaveBeenCalledTimes(1);
    const prompt = driver.invoke.mock.calls[0][0] as string;
    // The bytes at `bad`, from the mirror, and no later history.
    expect(prompt).toContain("export const calc = () => 7; // clear");
    expect(prompt).not.toContain(LATER);
    // The culprit's own change, parent to culprit, is the model's view of what broke.
    expect(prompt).toContain('"introducingChange": "diff --git a/src/calc.js b/src/calc.js');
    expect(prompt).toContain(`"failureSignature": "${FAILURE_SIGNATURE}"`);
    expect(prompt).toContain('"introducedBy": "');
    expect(prompt).toContain('"passingParent": "');
    expect(prompt).toContain("+export const calc = () => 5; // clear");
    expect(services.execute).toHaveBeenCalledTimes(5);
    expect(savedReport()).toEqual(report);
  }, 60_000);

  it("never reaches the driver, files or verifier for a case that is not proven", async () => {
    addCase("blocked", outcomes(8, 5, { 4: "build" }));
    addCase("wrong-endpoint", outcomes(5, 9));
    addCase("untestable", outcomes(5, 3, { 0: "build" }));
    const driver = driverFor();
    const services = servicesFor();
    const loadFiles = vi.fn();
    const ids = ["blocked", "wrong-endpoint", "untestable"];
    const report = await runLiveVerified(
      options(ids, driver, services),
      environment(newFake(), { loadFiles }),
    );
    expect(report?.cases.map((c) => [c.caseId, c.verdict, c.decision])).toEqual([
      ["blocked", "ambiguous", "not_attempted"],
      ["wrong-endpoint", "invalid", "not_attempted"],
      ["untestable", "untestable", "not_attempted"],
    ]);
    expect(report?.totals.ready).toBe(0);
    expect(loadFiles).not.toHaveBeenCalled();
    expect(driver.invoke).not.toHaveBeenCalled();
    expect(services.execute).not.toHaveBeenCalled();
    expect(services.lookup).not.toHaveBeenCalled();
  }, 60_000);

  it("passes verifier feedback into a real second repair call after needs_work", async () => {
    addCase("clear", outcomes(6, 3));
    const driver = driverFor();
    driver.invoke.mockImplementation(async (prompt: string) => ({
      result: {
        ok: true,
        durationMs: 0,
        text: JSON.stringify({
          source: [
            {
              find: [...prompt.matchAll(/export const calc = \(\) => \d+; \/\/ [\w-]+/g)].at(
                -1,
              )?.[0],
              replace: "export const calc = () => 42;",
            },
          ],
          test: [
            {
              find: "calc();\n",
              replace: 'calc();\nif (calc() !== 42) throw new Error("expected 42");\n',
            },
          ],
        }),
      },
      actualMicros: prompt.includes('"attempt": 2') ? 0 : null,
    }));
    const services = servicesFor();
    services.execute.mockImplementation(async (_item, request) => {
      const evidenceRefs = [`ev-${request.step}`];
      const diffSha256 = [...request.diffSha256];
      if (request.step === "red")
        return { status: "failed", kind: "expected", diffSha256, evidenceRefs };
      if (request.step === "green")
        return {
          status: "failed",
          testFailure: `Failing test: passes the section source text to the function\nExpected: 'hello'\nActual: 'llo{{'`,
          diffSha256,
          evidenceRefs,
        };
      return { status: "passed", diffSha256, evidenceRefs };
    });
    const report = await runLiveVerified(
      options(["clear"], driver, services),
      environment(newFake()),
    );
    expect(report?.totals.ready).toBe(0);
    expect(report?.cases[0]).toMatchObject({ decision: "needs_work" });
    expect(driver.invoke).toHaveBeenCalledTimes(2);
    const retryPrompt = driver.invoke.mock.calls[1]?.[0] as string;
    expect(retryPrompt).toContain('"attempt": 2');
    expect(retryPrompt).toContain('"verifierFeedback": "Stage failed: green');
    expect(retryPrompt).toContain("Failing test: passes the section source text to the function");
    expect(retryPrompt).toContain("Expected: 'hello'");
    expect(retryPrompt).toContain("Actual: 'llo{{'");
  }, 60_000);

  it("fails only the case when its approved file is missing, without a model call", async () => {
    addCase("clear", outcomes(6, 3));
    const driver = driverFor();
    const services = servicesFor();
    const report = await runLiveVerified(
      options(["clear"], driver, services, {
        repairPaths: {
          clear: { source: "src/absent.js", test: TEST, failureSignature: FAILURE_SIGNATURE },
        },
      }),
      environment(newFake()),
    );
    expect(report?.cases[0]).toMatchObject({ verdict: "identified", decision: "not_attempted" });
    expect(report?.cases[0].risks).toContain("invalid_repair_input");
    expect(driver.invoke).not.toHaveBeenCalled();
    expect(services.execute).not.toHaveBeenCalled();
  }, 60_000);

  it("resumes after a scanner interruption without repeating a probe, model call or check", async () => {
    addCase("clear", outcomes(8, 5));
    const fake = newFake();
    const driver = driverFor();
    const services = servicesFor();
    const controller = new AbortController();
    services.poll.mockImplementationOnce(async () => {
      controller.abort(new Error("interruption"));
      return null;
    });
    await expect(
      runLiveVerified(
        options(["clear"], driver, services, { signal: controller.signal }),
        environment(fake),
      ),
    ).rejects.toThrow(/interruption/);
    const probes = [...fake.repros];

    const report = await runLiveVerified(
      options(["clear"], driver, services, { resume: true }),
      environment(fake),
    );
    expect(report).toMatchObject({ interruptions: 1, totals: { cases: 1, ready: 1 } });
    expect(fake.repros).toEqual(probes);
    expect(driver.invoke).toHaveBeenCalledTimes(1);
    expect(services.execute).toHaveBeenCalledTimes(5);
    expect(
      await runLiveVerified(
        options(["clear"], driver, services, { resume: true }),
        environment(fake),
      ),
    ).toEqual(report);
  }, 60_000);

  it("recovers from an unavailable mirror before any model call, and from a power cut after one", async () => {
    addCase("clear", outcomes(6, 3));
    const fake = newFake();
    const driver = driverFor();
    const services = servicesFor();
    const broken = environment(fake, {
      mirror: () => {
        throw new Error("mirror offline");
      },
    });
    await expect(runLiveVerified(options(["clear"], driver, services), broken)).rejects.toThrow(
      "mirror offline",
    );
    expect(driver.invoke).not.toHaveBeenCalled();
    const probes = [...fake.repros];

    driver.invoke.mockRejectedValueOnce(new Error("power loss"));
    await expect(
      runLiveVerified(options(["clear"], driver, services, { resume: true }), environment(fake)),
    ).rejects.toThrow("power loss");
    // Usage is unknown after a crash during dispatch, so nothing is paid for or resent.
    const report = await runLiveVerified(
      options(["clear"], driver, services, { resume: true }),
      environment(fake),
    );
    expect(report?.cases[0].risks).toContain("usage_unresolved");
    expect(report?.totals.ready).toBe(0);
    expect(driver.invoke).toHaveBeenCalledTimes(1);
    expect(services.execute).not.toHaveBeenCalled();
    expect(fake.repros).toEqual(probes);
  }, 60_000);

  it("passes services intact: an optional submit runs only when the caller supplied it", async () => {
    addCase("clear", outcomes(6, 3));
    const services = servicesFor();
    services.lookup.mockResolvedValue(null);
    const submit = vi.fn(async (expected: Parameters<NonNullable<typeof services.submit>>[0]) => ({
      ...expected,
      taskId: "task-1",
    }));
    const without = await runLiveVerified(
      options(["clear"], driverFor(), services),
      environment(newFake()),
    );
    expect(without?.cases[0].decision).toBe("unverified");
    expect(submit).not.toHaveBeenCalled();

    rmSync(stateDir, { recursive: true });
    rmSync(join(root, "engine"), { recursive: true });
    const withSubmit = await runLiveVerified(
      options(["clear"], driverFor(), { ...services, submit }),
      environment(newFake()),
    );
    expect(withSubmit?.cases[0].decision).toBe("ready_for_review");
    expect(submit).toHaveBeenCalledTimes(1);
  }, 60_000);
});

describe("opt-in guards", () => {
  it("rejects demo adapters, missing or unapproved paths and any changed policy on resume", async () => {
    addCase("clear", outcomes(6, 3));
    const fake = newFake();
    const services = servicesFor();
    const run = (extra: Partial<LiveVerifiedOptions>, driver: RepairDriver = driverFor()) =>
      runLiveVerified(options(["clear"], driver, services, extra), environment(fake));

    await expect(run({}, fixtureDriver)).rejects.toThrow(/trusted driver/);
    await expect(run({}, { ...driverFor(), id: "sample-chatgpt" })).rejects.toThrow(/trusted/);
    await expect(run({ repairPaths: {} })).rejects.toThrow(/approved repair paths/);
    for (const bad of [
      "../escape.js",
      "src/node_modules/x.js",
      "lib/.hidden/calc.js",
      "src/calc.sh",
      TEST,
    ]) {
      await expect(run({ repairPaths: { clear: { source: bad, test: TEST, failureSignature: FAILURE_SIGNATURE } } })).rejects.toThrow(
        /approved repair paths/,
      );
    }
    await expect(
      run({
        repairPaths: {
          clear: { source: SOURCE, test: TEST, failureSignature: FAILURE_SIGNATURE },
          extra: { source: SOURCE, test: TEST, failureSignature: FAILURE_SIGNATURE },
        },
      }),
    ).rejects.toThrow(/not queued/);
    expect(fake.executions).toBe(0);

    const stopped = await run({ stopAfter: "investigator" });
    expect(stopped).toBeUndefined();
    await expect(
      run({
        resume: true,
        repairPaths: {
          clear: { source: "src/other.js", test: TEST, failureSignature: FAILURE_SIGNATURE },
        },
      }),
    ).rejects.toThrow(/fingerprint/);
  }, 60_000);

  it("refuses a verification plan that names other files than the approved pair", async () => {
    addCase("clear", outcomes(6, 3));
    const services = servicesFor();
    services.plan = () => ({
      source: "src/other.js",
      test: TEST,
      project: "test-project",
      candidate: "4".repeat(40),
    });
    await expect(
      runLiveVerified(options(["clear"], driverFor(), services), environment(newFake())),
    ).rejects.toThrow(/approved repair files/);
  }, 60_000);
});

// A fake docker client: it never runs target code. It inspects the archive it was given to decide
// whether the (scripted) regression test fails or passes, so each verification step is distinct.
const FAKE_DOCKER = `#!${process.execPath}
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const args = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(join(__dirname, "config.json")));
const containers = join(__dirname, "containers");
const file = (name) => join(containers, name);
fs.appendFileSync(join(__dirname, "calls"), JSON.stringify({ args }) + "\\n");
const show = (path) => spawnSync("tar", ["-xOf", join(__dirname, "build.tar"), path], { encoding: "utf8" }).stdout;
if (args[0] === "context") console.log(config.host);
else if (args[0] === "version") console.log("linux");
else if (args[0] === "image") console.log(config.image);
else if (args[0] === "ps") {
  const [kind, ...value] = args.at(-1).split("=");
  for (const name of fs.readdirSync(containers)) {
    const labels = fs.readFileSync(file(name), "utf8").split("\\n");
    if (kind === "name" ? name === value[0] : labels.includes(value.join("="))) console.log(name);
  }
} else if (args[0] === "rm") {
  for (const name of args.filter((arg) => !arg.startsWith("-")).slice(1)) fs.rmSync(file(name), { force: true });
} else if (args[0] === "run") {
  const name = args[args.indexOf("--name") + 1];
  const at = args.indexOf("-c");
  const nonce = args[at + 3];
  const mode = args[at + 4];
  const labels = args.filter((_, index) => args[index - 1] === "--label");
  fs.writeFileSync(file(name), labels.join("\\n"));
  const chunks = [];
  process.stdin.on("data", (chunk) => chunks.push(chunk));
  process.stdin.on("end", () => {
    if (mode === "build") fs.writeFileSync(join(__dirname, "build.tar"), Buffer.concat(chunks));
    process.stderr.write(nonce + " ready\\n");
    // Red: the new test on the old source. Everything else passes.
    const red = mode !== "build" && show("tests/calc.test.js").includes("expected 42") && !show("src/calc.js").includes("=> 42");
    if (red) process.stdout.write("Error: expected 2, received 0\\n");
    fs.rmSync(file(name), { force: true });
    process.exitCode = red ? 1 : 0;
  });
}
`;

function fakeDocker(): string {
  const dir = join(root, "fake");
  mkdirSync(join(dir, "containers"), { recursive: true });
  mkdirSync(join(root, "case"), { recursive: true });
  writeFileSync(join(root, "case", "repro.mjs"), "// repro");
  writeFileSync(join(dir, "docker.cjs"), FAKE_DOCKER);
  chmodSync(join(dir, "docker.cjs"), 0o755);
  writeFileSync(join(dir, "calls"), "");
  const config = { host: "unix:///fake.sock", image: `sha256:${"c".repeat(64)}` };
  writeFileSync(join(dir, "config.json"), JSON.stringify(config));
  return join(dir, "docker.cjs");
}

const dockerRuns = () =>
  readFileSync(join(root, "fake", "calls"), "utf8")
    .split("\n")
    .filter(Boolean)
    .filter((line) => JSON.parse(line).args[0] === "run").length;

function liveFactory(
  docker: string,
  wrap?: (services: VerificationServices) => VerificationServices,
) {
  return (diffs: ProposalDiffLookup) => {
    const services = createLiveServices({
      runId,
      stateDir: join(root, "sandbox"),
      caseFiles: () => join(root, "case"),
      cases: {
        clear: {
          source: SOURCE,
          test: TEST,
          project: "target-proj",
          testCommand: ["node", "--test", "{test}"],
          failureSignature: "expected 2, received 0",
        },
      },
      diffs,
      mirror: (item) => mirrors.get(item.caseId) as string,
      tmpDir: join(root, "scratch"),
      docker,
    });
    return wrap ? wrap(services) : services;
  };
}

describe("verified live run with createLiveServices", () => {
  it("builds services from the run's own proposals, and answers from the journal after a resume", async () => {
    addCase("clear", outcomes(8, 5));
    const docker = fakeDocker();
    const fake = newFake();
    const driver = driverFor();
    const controller = new AbortController();
    let executes = 0;
    const interrupting = (services: VerificationServices): VerificationServices => ({
      ...services,
      async execute(item, request, context) {
        // Stop in the middle of the checks, after two steps have been committed.
        if (++executes === 3) {
          controller.abort(new Error("interruption"));
          return { status: "cancelled", evidenceRefs: [] };
        }
        return services.execute(item, request, context);
      },
    });
    await expect(
      runLiveVerified(
        {
          ...options(["clear"], driver, servicesFor(), { signal: controller.signal }),
          services: undefined,
          createServices: liveFactory(docker, interrupting),
        },
        environment(fake),
      ),
    ).rejects.toThrow(/interruption/);
    const probes = [...fake.repros];
    expect(dockerRuns()).toBe(4);

    // A new process: new services, no memory of the proposal. Only the journal remains.
    const report = await runLiveVerified(
      {
        ...options(["clear"], driver, servicesFor(), { resume: true }),
        services: undefined,
        createServices: liveFactory(docker),
      },
      environment(fake),
    );
    expect(report).toMatchObject({ interruptions: 1, totals: { cases: 1, ready: 0 } });
    // No scanner is configured, so every test check passed yet nothing is certified.
    expect(report?.cases[0]).toMatchObject({
      verdict: "identified",
      decision: "unverified",
      evidence: { checks: { before: "fail", after: "pass", repro: "pass", suite: "pass" } },
    });
    expect(driver.invoke).toHaveBeenCalledTimes(1);
    expect(fake.repros).toEqual(probes);
    // Five steps, a build and a run each; the two steps already committed were not repeated.
    expect(dockerRuns()).toBe(10);
    // The last sandbox saw bad plus the model's two diffs.
    const tar = join(root, "fake", "build.tar");
    const read = (path: string) => execFileSync("tar", ["-xOf", tar, path], { encoding: "utf8" });
    expect(read(SOURCE)).toBe("export const calc = () => 42;\n");
    expect(read(TEST)).toContain("expected 42");
    expect(savedReport()).toEqual(report);
  }, 90_000);

  it("needs exactly one of services and createServices", async () => {
    addCase("clear", outcomes(6, 3));
    const fake = newFake();
    const both = {
      ...options(["clear"], driverFor(), servicesFor()),
      createServices: liveFactory(fakeDocker()),
    };
    await expect(runLiveVerified(both, environment(fake))).rejects.toThrow(/trusted driver/);
    const neither = { ...options(["clear"], driverFor(), servicesFor()), services: undefined };
    await expect(runLiveVerified(neither, environment(fake))).rejects.toThrow(/trusted driver/);
    expect(fake.executions).toBe(0);
  });

  it("answers no diffs for another case or digest", async () => {
    addCase("clear", outcomes(6, 3));
    let lookup: ProposalDiffLookup | undefined;
    const report = await runLiveVerified(
      {
        ...options(["clear"], driverFor(), servicesFor()),
        services: undefined,
        createServices: (diffs) => {
          lookup = diffs;
          return servicesFor();
        },
      },
      environment(newFake()),
    );
    expect(report?.cases[0]?.decision).toBe("ready_for_review");
    const item = manifests.get("clear") as RegressionCase;
    // After the run the last verified proposal is still current, but not for other inputs.
    expect(lookup?.(item, "0".repeat(64))).toBeUndefined();
    expect(lookup?.({ ...item, caseId: "other" }, "0".repeat(64))).toBeUndefined();
  }, 60_000);
});
