// Offline: `runVerifiedLive` (the `live --repair` wiring) over real manifests, mirrors, engine,
// journal, Fixer, live services and Scribe. Only the sandbox, Docker client and Tirion client are
// scripted. No network, token or model.
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { runVerifiedLive, type VerifiedRunOptions } from "../src/cli/verified.js";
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

function setup() {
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
      repository: "test-adapter",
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
  const client: TirionClient = async (req) => {
    calls.push({ cwd: req.cwd, model: req.model, timeoutSeconds: req.timeoutSeconds });
    expect(readdirSync(req.cwd)).toEqual([]);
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
  return { calls, dependencies, workspaces };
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
      options({ sonar: { project: "khatri-viren_kab-toota-mustache", organization: "o" } }),
      dependencies,
    ),
  ).rejects.toThrow(/token/);
  await expect(
    runVerifiedLive(
      {
        ...options({ sonar: { project: "khatri-viren_kab-toota", organization: "o" } }),
        token: "fake",
      },
      dependencies,
    ),
  ).rejects.toThrow(/non-product/);
  expect(calls).toEqual([]);
});
