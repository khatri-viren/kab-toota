// Offline: `runVerifiedLive` (the `live --repair` wiring) over real manifests, mirrors, engine,
// journal, Fixer, live services and Scribe. Only the sandbox, Docker client and Tirion client are
// scripted. No network, token or model.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { runVerifiedLive, type VerifiedRunOptions } from "../src/cli/verified.js";
import {
  MUSTACHE_REPOSITORY,
  MUSTACHE_SONAR_PROJECT,
  type Receipt,
  type Target,
  type TargetScanner,
} from "../src/integrations/sonar/index.js";
import type { TirionClient } from "../src/integrations/tirion/driver.js";
import { investigationWorkers } from "../src/runtime/live.js";
import { FakeExecutor, manifestFor, type Outcome } from "./support/investigation.js";
import { createRepository } from "./support/repository.js";

const runId = "live-cli-verified";
const SOURCE = "lib/calc.js";
const TEST = "test/calc.test.js";
const TEST_BODY = 'import { calc } from "../lib/calc.js";\ncalc();\n';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kab-live-cli-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const FAKE_DOCKER = `#!${process.execPath}
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const args = process.argv.slice(2);
const containers = join(__dirname, "containers");
fs.appendFileSync(join(__dirname, "calls"), JSON.stringify({ args }) + "\\n");
const show = (path) => spawnSync("tar", ["-xOf", join(__dirname, "build.tar"), path], { encoding: "utf8" }).stdout;
if (args[0] === "context") console.log("unix:///fake.sock");
else if (args[0] === "version") console.log("linux");
else if (args[0] === "image") console.log("sha256:" + "c".repeat(64));
else if (args[0] === "ps" || args[0] === "rm") {}
else if (args[0] === "run") {
  const at = args.indexOf("-c");
  const nonce = args[at + 3];
  const mode = args[at + 4];
  const chunks = [];
  process.stdin.on("data", (chunk) => chunks.push(chunk));
  process.stdin.on("end", () => {
    if (mode === "build") fs.writeFileSync(join(__dirname, "build.tar"), Buffer.concat(chunks));
    process.stderr.write(nonce + " ready\\n");
    const red = mode !== "build" && show(${JSON.stringify(TEST)}).includes("expected 42") && !show(${JSON.stringify(SOURCE)}).includes("=> 42");
    if (red) process.stdout.write("1 failing\\n");
    process.exitCode = red ? 1 : 0;
  });
}
`;

function setup(mustache: readonly string[] = []) {
  const casesDir = join(root, "cases");
  mkdirSync(casesDir);
  const mirrors = new Map<string, string>();
  const byCommit = new Map<string, Outcome>();
  for (const caseId of ["approved-case", "plain-case", "spare-case"]) {
    const list = Array.from({ length: 6 }, (_, i): Outcome => (i >= 3 ? "fail" : "pass"));
    const files = list.map((_, i) => ({
      [SOURCE]: `export const calc = () => ${i}; // ${caseId}\n`,
      [TEST]: TEST_BODY,
    }));
    const source = join(root, "source", caseId);
    const commits = createRepository(source, files);
    const mirror = join(root, "mirrors", `${caseId}.git`);
    execFileSync("git", ["clone", "--bare", "--quiet", source, mirror], {
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    });
    rmSync(source, { recursive: true, force: true });
    mirrors.set(caseId, mirror);
    for (const [i, outcome] of list.entries()) byCommit.set(commits[i], outcome);
    const manifest = {
      ...manifestFor(commits),
      caseId,
      repository: mustache.includes(caseId) ? MUSTACHE_REPOSITORY : "test-adapter",
      timeoutMs: 30_000,
    };
    writeFileSync(join(casesDir, `${caseId}.json`), JSON.stringify(manifest));
    mkdirSync(join(casesDir, caseId));
    writeFileSync(join(casesDir, caseId, "repro.mjs"), "// repro\n");
    writeFileSync(
      join(casesDir, caseId, "repair.json"),
      JSON.stringify({
        source: SOURCE,
        test: TEST,
        testCommand: ["node", "--test", "{test}"],
        failureSignature: "failing",
      }),
    );
  }

  const fake = join(root, "fake");
  mkdirSync(join(fake, "containers"), { recursive: true });
  writeFileSync(join(fake, "docker.cjs"), FAKE_DOCKER);
  chmodSync(join(fake, "docker.cjs"), 0o755);
  writeFileSync(join(fake, "calls"), "");

  const calls: { cwd: string; model?: string; timeoutSeconds: number }[] = [];
  const limit = { after: Number.POSITIVE_INFINITY };
  const client: TirionClient = async (req) => {
    calls.push({ cwd: req.cwd, model: req.model, timeoutSeconds: req.timeoutSeconds });
    expect(readdirSync(req.cwd)).toEqual([]);
    if (calls.length > limit.after) {
      return {
        ok: false,
        kind: "usage_limit",
        retryable: false,
        message: "provider usage limit reached",
        exitCode: 0,
        signal: null,
        durationMs: 1,
      };
    }
    return {
      ok: true,
      durationMs: 0,
      usage: { tokens: 1 },
      // The Fixer's reply format: targeted {find, replace} edits per approved file.
      text: JSON.stringify({
        source: [
          { find: "export const calc = () => 5;", replace: "export const calc = () => 42;" },
        ],
        test: [
          {
            find: "calc();\n",
            replace: 'calc();\nif (calc() !== 42) throw new Error("expected 42");\n',
          },
        ],
      }),
    };
  };
  const executor = new FakeExecutor((commit) => byCommit.get(commit) ?? "pass");
  const workspaces = join(root, "workspaces");
  mkdirSync(workspaces);
  const dependencies = {
    casesDir,
    stateRoot: join(root, "state"),
    client,
    docker: join(fake, "docker.cjs"),
    tmpDir: workspaces,
    environment: {
      stateDir: join(root, "live"),
      executionSha: "a".repeat(40),
      mirror: (item: { caseId: string }) => mirrors.get(item.caseId) as string,
      workers: investigationWorkers({
        runId,
        stateDir: join(root, "engine"),
        repository: (item) => mirrors.get(item.caseId) as string,
        createExecutor: async () => Object.assign(executor, { reapOrphans: async () => 0 }),
      }),
    },
  };
  return { calls, dependencies, workspaces, limit };
}

const options = (over: Partial<VerifiedRunOptions["repair"]> = {}): VerifiedRunOptions => ({
  runId,
  caseIds: ["approved-case", "plain-case"],
  reserveIds: [],
  targetMs: 0,
  resume: false,
  signal: new AbortController().signal,
  repair: {
    profile: "claude-plan",
    model: "claude-opus-5",
    budgetMicros: 1_000,
    approveSource: ["approved-case"],
    ...over,
  },
});

it("repairs only the approved case and ends unverified without a scanner", async () => {
  const { calls, dependencies, workspaces } = setup();
  const report = await runVerifiedLive(options(), dependencies);

  expect(report?.cases.map((c) => [c.caseId, c.verdict, c.decision])).toEqual([
    ["approved-case", "identified", "unverified"],
    ["plain-case", "identified", "not_attempted"],
  ]);
  expect(report?.cases[0]).toMatchObject({
    evidence: { checks: { before: "fail", after: "pass", repro: "pass", suite: "pass" } },
  });
  // One paid call, for the approved case only, with the pinned model, in a removed workspace.
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ model: "claude-opus-5", timeoutSeconds: 900 });
  expect(readdirSync(workspaces)).toEqual([]);

  // Resuming with other repair settings is refused by the journal fingerprint.
  await expect(
    runVerifiedLive({ ...options({ model: "claude-sonnet-5-5" }), resume: true }, dependencies),
  ).rejects.toThrow(/fingerprint/);
  await expect(
    runVerifiedLive({ ...options({ budgetMicros: 2_000 }), resume: true }, dependencies),
  ).rejects.toThrow(/fingerprint/);
  expect(calls).toHaveLength(1);
}, 120_000);

it("uses the estimate for multiple calls, respects the budget, and binds it on resume", async () => {
  const { calls, dependencies, workspaces } = setup();
  const caseIds = ["approved-case", "plain-case", "spare-case"];
  const opts = {
    ...options({ budgetMicros: 500, estimateMicros: 250, approveSource: caseIds }),
    caseIds,
  };
  const report = await runVerifiedLive(opts, dependencies);
  expect(report?.costMicros).toBeNull();
  expect(report?.cases).toMatchObject([
    { caseId: "approved-case", decision: "unverified" },
    { caseId: "plain-case", decision: "unverified" },
    { caseId: "spare-case", decision: "not_attempted", risks: ["budget_run_limit"] },
  ]);
  expect(calls).toHaveLength(2);
  expect(readdirSync(workspaces)).toEqual([]);
  await expect(
    runVerifiedLive(
      { ...opts, resume: true, repair: { ...opts.repair, estimateMicros: 249 } },
      dependencies,
    ),
  ).rejects.toThrow(/fingerprint/);
  expect(calls).toHaveLength(2);
}, 120_000);

it("rejects a disallowed path from repair.json before starting work", async () => {
  const { calls, dependencies } = setup();
  writeFileSync(
    join(dependencies.casesDir, "approved-case", "repair.json"),
    JSON.stringify({
      source: "lib/node_modules/calc.js",
      test: TEST,
      testCommand: ["node", "--test", "{test}"],
      failureSignature: "failing",
    }),
  );
  await expect(runVerifiedLive(options(), dependencies)).rejects.toThrow(/not approved/);
  expect(calls).toHaveLength(0);
});

it("refuses an approved case that is not queued and sonar settings without a token", async () => {
  const { calls, dependencies } = setup();
  await expect(
    runVerifiedLive(options({ approveSource: ["elsewhere"] }), dependencies),
  ).rejects.toThrow(/queued/);
  await expect(
    runVerifiedLive(
      options({
        sonar: { project: MUSTACHE_SONAR_PROJECT, organization: "o", cases: ["approved-case"] },
      }),
      dependencies,
    ),
  ).rejects.toThrow(/token/);
  await expect(
    runVerifiedLive(
      {
        ...options({
          sonar: { project: "khatri-viren_kab-toota", organization: "o", cases: ["approved-case"] },
        }),
        token: "fake",
      },
      dependencies,
    ),
  ).rejects.toThrow(/non-product/);
  expect(calls).toEqual([]);
});

// --- Selective Mustache scanning: fake scanner adapter and fake SonarCloud, no network. ---

const TOKEN = "fake-sonar-token-123";

/** In-memory scanner adapter that, like the real one, asks `tree` for the exact scan inputs. */
function fakeScanner() {
  const receipts = new Map<string, Receipt>();
  const seen: { lookups: Target[]; submits: Target[]; trees: string[] } = {
    lookups: [],
    submits: [],
    trees: [],
  };
  const create = (settings: {
    project: string;
    organization: string;
    token: string;
    tree: (expected: Target, which: "base" | "candidate", destination: string) => Promise<void>;
  }): TargetScanner => ({
    async lookup(expected, key) {
      seen.lookups.push(expected);
      return receipts.get(key) ?? null;
    },
    async submit(expected, key) {
      seen.submits.push(expected);
      expect(settings.project).toBe(MUSTACHE_SONAR_PROJECT);
      const dir = mkdtempSync(join(tmpdir(), "kab-fake-scan-"));
      try {
        for (const which of ["base", "candidate"] as const) {
          await settings.tree(expected, which, join(dir, `${which}.tar`));
          seen.trees.push(which);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
      const saved = { ...expected, taskId: "task-1" };
      receipts.set(key, saved);
      return saved;
    },
  });
  return { create, receipts, seen };
}

/** Fake SonarCloud: every analysis succeeds and passes the gate. */
function fakeSonar(onRequest: () => void = () => {}) {
  const request = (async (url: string) => {
    onRequest();
    return Response.json(
      url.includes("ce/task")
        ? {
            task: {
              id: "task-1",
              componentKey: MUSTACHE_SONAR_PROJECT,
              type: "REPORT",
              status: "SUCCESS",
              analysisId: "analysis-1",
            },
          }
        : { projectStatus: { status: "OK" } },
    );
  }) as unknown as typeof fetch;
  return request;
}

const scanOptions = (
  caseIds: string[],
  approve: string[],
  scan: string[],
  over: Partial<VerifiedRunOptions> = {},
): VerifiedRunOptions => ({
  ...options({
    budgetMicros: 1_000,
    estimateMicros: 250,
    approveSource: approve,
    sonar: { project: MUSTACHE_SONAR_PROJECT, organization: "khatri-viren", cases: scan },
  }),
  caseIds,
  token: TOKEN,
  ...over,
});

it("scans only the selected Mustache case in a mixed queue", async () => {
  const { calls, dependencies } = setup(["approved-case"]);
  const scanner = fakeScanner();
  const report = await runVerifiedLive(
    scanOptions(
      ["approved-case", "plain-case", "spare-case"],
      ["approved-case", "plain-case"],
      ["approved-case"],
    ),
    { ...dependencies, createScanner: scanner.create, request: fakeSonar() },
  );
  expect(report?.cases.map((c) => [c.caseId, c.decision])).toEqual([
    // The selected case passed every check and a matching gate.
    ["approved-case", "ready_for_review"],
    // An approved, unselected case is repaired and tested but never uploaded.
    ["plain-case", "unverified"],
    // A case that was not approved for repair is investigated only.
    ["spare-case", "not_attempted"],
  ]);
  expect(calls).toHaveLength(2);
  expect(scanner.seen.submits).toHaveLength(1);
  expect(scanner.seen.submits[0].project).toBe(MUSTACHE_SONAR_PROJECT);
  expect(scanner.seen.trees).toEqual(["base", "candidate"]);
  // The unselected case's target never reached the adapter, even for a read-only lookup.
  expect(scanner.seen.lookups).toHaveLength(1);
  expect(JSON.stringify(report)).not.toContain(TOKEN);
}, 120_000);

it("refuses scan selections outside the Mustache approval before any model call", async () => {
  const { calls, dependencies } = setup(["approved-case"]);
  const scanner = fakeScanner();
  const run = (over: Partial<VerifiedRunOptions["repair"]>, caseIds?: string[]) =>
    runVerifiedLive(
      {
        ...scanOptions(
          caseIds ?? ["approved-case", "plain-case"],
          ["approved-case", "plain-case"],
          ["approved-case"],
        ),
        repair: {
          ...scanOptions([], ["approved-case", "plain-case"], ["approved-case"]).repair,
          ...over,
        },
      },
      { ...dependencies, createScanner: scanner.create, request: fakeSonar() },
    );
  const sonar = (cases: string[], project = MUSTACHE_SONAR_PROJECT) => ({
    sonar: { project, organization: "khatri-viren", cases },
  });
  // Not a reviewed Mustache manifest.
  await expect(run(sonar(["plain-case"]))).rejects.toThrow(/Mustache/);
  // Not approved for repair, empty, duplicated, or another destination.
  await expect(run({ approveSource: ["approved-case"], ...sonar(["plain-case"]) })).rejects.toThrow(
    /Mustache/,
  );
  await expect(run(sonar([]))).rejects.toThrow(/Mustache/);
  await expect(run(sonar(["approved-case", "approved-case"]))).rejects.toThrow(/Mustache/);
  await expect(run(sonar(["approved-case"], "khatri-viren_kab-toota-other"))).rejects.toThrow(
    /Mustache/,
  );
  expect(calls).toHaveLength(0);
  expect(scanner.seen.submits).toHaveLength(0);
});

it("binds the selection to the journal fingerprint", async () => {
  const { dependencies } = setup(["approved-case", "plain-case"]);
  const scanner = fakeScanner();
  const deps = { ...dependencies, createScanner: scanner.create, request: fakeSonar() };
  const caseIds = ["approved-case", "plain-case"];
  await runVerifiedLive(scanOptions(caseIds, caseIds, ["approved-case"]), deps);
  await expect(
    runVerifiedLive({ ...scanOptions(caseIds, caseIds, caseIds), resume: true }, deps),
  ).rejects.toThrow(/fingerprint/);
  expect(scanner.seen.submits).toHaveLength(1);
}, 120_000);

it("continues past a provider usage limit: later cases are investigated but not repaired or scanned", async () => {
  const { calls, dependencies, limit } = setup(["approved-case"]);
  limit.after = 0;
  const scanner = fakeScanner();
  const report = await runVerifiedLive(
    scanOptions(
      ["approved-case", "plain-case"],
      ["approved-case", "plain-case"],
      ["approved-case"],
    ),
    { ...dependencies, createScanner: scanner.create, request: fakeSonar() },
  );
  expect(calls).toHaveLength(1);
  expect(report?.cases).toMatchObject([
    { caseId: "approved-case", verdict: "identified", decision: "not_attempted" },
    { caseId: "plain-case", verdict: "identified", decision: "not_attempted" },
  ]);
  expect(report?.cases[1].risks).toContain("tirion_usage_limit");
  expect(scanner.seen.submits).toHaveLength(0);
  expect(scanner.seen.lookups).toHaveLength(0);
}, 120_000);

it("resumes an interrupted scan from the durable receipt without a second upload or model call", async () => {
  const { calls, dependencies } = setup(["approved-case"]);
  const scanner = fakeScanner();
  const controller = new AbortController();
  const deps = { ...dependencies, createScanner: scanner.create };
  await expect(
    runVerifiedLive(
      scanOptions(["approved-case"], ["approved-case"], ["approved-case"], {
        signal: controller.signal,
      }),
      {
        ...deps,
        // The process is interrupted while the analysis is polled.
        request: fakeSonar(() => controller.abort(new Error("interruption"))),
      },
    ),
  ).rejects.toThrow(/interruption/);
  expect(scanner.seen.submits).toHaveLength(1);
  expect(scanner.receipts.size).toBe(1);

  const report = await runVerifiedLive(
    scanOptions(["approved-case"], ["approved-case"], ["approved-case"], { resume: true }),
    { ...deps, request: fakeSonar() },
  );
  expect(report?.cases[0]).toMatchObject({ decision: "ready_for_review" });
  expect(report?.interruptions).toBe(1);
  expect(scanner.seen.submits).toHaveLength(1);
  expect(calls).toHaveLength(1);
}, 120_000);
