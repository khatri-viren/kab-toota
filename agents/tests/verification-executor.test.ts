// Docker-free: a fake `docker` client records what it was asked to do. No target command runs.

import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, type Mock, test, vi } from "vitest";
import type { RegressionCase } from "../../contracts/index.js";
import { createEvidenceStore } from "../src/execution/evidence.js";
import {
  createStepExecutor,
  type StepExecutorOptions,
  testFailureExcerpt,
} from "../src/execution/verification.js";
import type { CallContext, StepName, StepRequest } from "../src/verifier/index.js";

// Behaviour per container comes from config.build (the build job) and config.run (everything else).
const FAKE = `#!${process.execPath}
const fs = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(join(__dirname, "config.json")));
const containers = join(__dirname, "containers");
const file = (name) => join(containers, name);
const fail = (text, code) => { process.stderr.write(text); process.exitCode = code; };
fs.appendFileSync(join(__dirname, "calls"), JSON.stringify({ args, env: process.env }) + "\\n");
if (args[0] === "context") console.log(config.host);
else if (args[0] === "version") config.down ? fail("Cannot connect", 1) : console.log("linux");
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
  const cfg = { ...config, ...(mode === "build" ? config.build : config.run) };
  const labels = args.filter((_, index) => args[index - 1] === "--label");
  fs.writeFileSync(file(name), labels.join("\\n"));
  const chunks = [];
  process.stdin.on("data", (chunk) => chunks.push(chunk));
  process.stdin.on("end", () => {
    fs.writeFileSync(join(__dirname, "received-" + mode), Buffer.concat(chunks));
    process.stderr.write(nonce + " ready\\n");
    process.stdout.write(cfg.stdout ?? "");
    const finish = (code) => {
      fs.rmSync(file(name), { force: true });
      process.exitCode = code;
    };
    if (!cfg.hang) return finish(cfg.exitCode ?? 0);
    const timer = setInterval(() => {
      if (fs.existsSync(file(name))) return;
      clearInterval(timer);
      finish(137);
    }, 10);
  });
}
`;

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const item: RegressionCase = {
  schemaVersion: 1,
  caseId: "case-1",
  repository: "fixture:none",
  good: "1".repeat(40),
  bad: "2".repeat(40),
  runtime: "node@24.8.0",
  build: ["npm", "run", "build"],
  repro: ["node", "/case/repro.mjs"],
  suite: ["npm", "test"],
  failureSignature: "expected 2, received 0",
  timeoutMs: 20_000,
};
const TEST_PATH = "tests/regression.test.js";
const SIGNATURE = "expected 2, received 0";
const TEST_COMMAND = ["node", "--test", TEST_PATH];
const TEST_COMMAND_TEMPLATE = ["node", "--test", "{test}"];

const operations: Record<StepName, string> = {
  ...{ baseline: "suite", red: "test", green: "test", repro: "repro", suite: "suite" },
};
const patches: Record<StepName, string[]> = {
  ...{ baseline: [], red: ["T"], green: ["T", "I"], repro: ["T", "I"], suite: ["T", "I"] },
};
function request(step: StepName, overrides: Partial<StepRequest> = {}): StepRequest {
  const diffs = patches[step].map((name) => `diff --git ${name}\n`);
  return {
    ...{ step, operation: operations[step] as StepRequest["operation"] },
    ...{ base: item.bad, testPath: TEST_PATH, diffs, diffSha256: diffs.map(sha) },
    ...overrides,
  };
}

/** A minimal valid tar: one file, then the end-of-archive blocks. */
function tar(name: string, content: string): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write(`${Buffer.byteLength(content).toString(8).padStart(11, "0")}\0`, 124);
  header[156] = 0x30;
  const data = Buffer.alloc(Math.ceil(Buffer.byteLength(content) / 512) * 512);
  data.write(content);
  return Buffer.concat([header, data, Buffer.alloc(1024)]);
}

let root: string;
let stateDir: string;
let caseDir: string;
let source: Mock<StepExecutorOptions["source"]>;

function configure(config: Record<string, unknown> = {}): void {
  const defaults = { host: "unix:///fake.sock", image: `sha256:${"c".repeat(64)}` };
  writeFileSync(join(root, "fake/config.json"), JSON.stringify({ ...defaults, ...config }));
}

function create(options: Partial<StepExecutorOptions> = {}) {
  return createStepExecutor({
    ...{ runId: "run-1", stateDir, caseFiles: () => caseDir, source },
    ...{ testCommand: TEST_COMMAND_TEMPLATE, failureSignature: SIGNATURE },
    docker: join(root, "fake/docker.cjs"),
    ...options,
  });
}

function context(options: Partial<CallContext> = {}): CallContext {
  return { signal: new AbortController().signal, deadlineMs: Date.now() + 20_000, ...options };
}

function runs(): string[][] {
  return readFileSync(join(root, "fake/calls"), "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line).args as string[])
    .filter((args) => args[0] === "run")
    .map((args) => args.slice(args.indexOf("-c") + 4));
}

const hasRuns = () => runs().length > 0;
const archives = () =>
  readdirSync(join(stateDir, "builds"), { recursive: true }).filter((f) => `${f}`.endsWith(".tar"));

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "kab-step-")));
  stateDir = join(root, "state");
  caseDir = join(root, "case");
  mkdirSync(join(root, "fake/containers"), { recursive: true });
  mkdirSync(caseDir);
  writeFileSync(join(caseDir, "repro.mjs"), "// repro");
  writeFileSync(join(root, "fake/docker.cjs"), FAKE);
  writeFileSync(join(root, "fake/calls"), "");
  chmodSync(join(root, "fake/docker.cjs"), 0o755);
  configure();
  source = vi.fn(async (_item, step, destination) => {
    writeFileSync(destination, tar("marker.txt", JSON.stringify([step.step, step.diffSha256])));
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

test("each step builds the prepared bytes and runs only its own reviewed command", async () => {
  vi.stubEnv("SECRET_TOKEN", "do-not-leak");
  const execute = create();
  const steps: [StepName, string[]][] = [
    ["baseline", item.suite],
    ["red", TEST_COMMAND],
    ["green", TEST_COMMAND],
    ["repro", item.repro],
    ["suite", item.suite],
  ];
  for (const [step, command] of steps) {
    const before = runs().length;
    const outcome = await execute(item, request(step), context());
    expect(outcome).toMatchObject({ status: "passed", diffSha256: request(step).diffSha256 });
    expect(outcome.kind).toBeUndefined();
    expect(outcome.evidenceRefs).toHaveLength(2);
    const [build, job] = runs().slice(before);
    expect(build.slice(0, 1).concat(build.slice(2))).toEqual(["build", ...item.build]);
    const mode = step === "repro" ? "repro" : "suite";
    expect(job.slice(0, 1).concat(job.slice(2))).toEqual([mode, ...command]);
    // The sandbox received the archive the trusted writer produced for this exact step.
    const received = readFileSync(join(root, "fake/received-build"));
    const expected = tar("marker.txt", JSON.stringify([step, request(step).diffSha256]));
    expect(received.subarray(0, expected.length)).toEqual(expected);
    expect(received.length).toBe(65536);
  }
  expect(source).toHaveBeenCalledTimes(5);
  const [, step, destination] = source.mock.calls[2];
  expect(step).toMatchObject({ step: "green", base: item.bad, diffs: request("green").diffs });
  expect(destination.startsWith(join(stateDir, "tmp", "run-1"))).toBe(true);
  expect(readFileSync(join(root, "fake/calls"), "utf8")).not.toContain("do-not-leak");
});

test("returns only a sanitized excerpt from a failing green Fixer test", async () => {
  const execute = create();
  configure({
    run: {
      exitCode: 1,
      stdout: `\n  1 failing\n\n  1) section source text passes to the function:\n     AssertionError [ERR_ASSERTION]: Expected values to be strictly equal\n+ actual - expected\n\n+ 'llo{{'\n- 'hello'\n     at /Volumes/private-mirror/repro.mjs:12:4\nREPRO_SECRET_MARKER\n`,
    },
  });
  const outcome = await execute(item, request("green"), context());
  expect(outcome).toMatchObject({ status: "failed" });
  expect(outcome.testFailure).toContain("Failing test: section source text passes to the function");
  expect(outcome.testFailure).toContain("Expected: 'hello'");
  expect(outcome.testFailure).toContain("Actual: 'llo{{'");
  expect(outcome.testFailure).not.toContain("/Volumes/private-mirror");
  expect(outcome.testFailure).not.toContain("repro.mjs");
  expect(outcome.testFailure).not.toContain("REPRO_SECRET_MARKER");
  expect(Buffer.byteLength(outcome.testFailure ?? "", "utf8")).toBeLessThanOrEqual(2048);

  configure({ run: { exitCode: 1, stdout: "REPRO_SECRET_MARKER" } });
  const red = await execute(item, request("red"), context());
  expect(red.testFailure).toBeUndefined();
});

test("trims excerpt fields and passes over blank ones", () => {
  const output = [
    "  1 failing",
    "",
    "  1) adds:",
    "     AssertionError [ERR_ASSERTION]: values differ   ",
    "      expected:   ",
    "      actual: 2\r",
    "      expected: 3",
  ].join("\n");
  expect(testFailureExcerpt(output)).toBe(
    "Failing test: adds\nAssertion: values differ\nExpected: 3\nActual: 2",
  );
});

test("only the reviewed signature makes a red run the expected bug", async () => {
  const execute = create();
  configure({ run: { exitCode: 1, stdout: `AssertionError: ${SIGNATURE}\n` } });
  const expected = await execute(item, request("red"), context());
  expect(expected).toMatchObject({ status: "failed", kind: "expected" });
  expect(expected.diffSha256).toEqual(request("red").diffSha256);
  expect(runs().at(-1)).toContain(TEST_PATH);
  expect(JSON.stringify(expected)).not.toContain("AssertionError");

  configure({ run: { exitCode: 1, stdout: "SyntaxError: nope\n" } });
  expect(await execute(item, request("red"), context())).toMatchObject({
    ...{ status: "failed", kind: "other" },
  });

  configure({ run: { exitCode: 0 } });
  const passed = await execute(item, request("red"), context());
  expect(passed.status).toBe("passed");
  expect(passed.kind).toBeUndefined();

  // The test could not even be started: that is a setup error, never a red result.
  configure({ run: { exitCode: 127, stdout: SIGNATURE } });
  expect(await execute(item, request("red"), context())).toMatchObject({ status: "error" });
});

test("failed baseline and suite steps carry opaque ids, coarse unless a parser is supplied", async () => {
  configure({
    run: { exitCode: 1, stdout: "not ok 1 - alpha\nnot ok 2 - beta\nnot ok 1 - alpha\n" },
  });
  const coarse = await create()(item, request("baseline"), context());
  expect(coarse).toMatchObject({ status: "failed", failureIds: ["suite-failed"], diffSha256: [] });

  const parse = (output: string) =>
    [...output.matchAll(/not ok \d+ - (\w+)/g)].map((match) => `t-${match[1]}`);
  const fine = await create({ failureIds: parse })(item, request("suite"), context());
  expect(fine).toMatchObject({ status: "failed", failureIds: ["t-alpha", "t-beta"] });

  // A parser that yields unusable ids fails closed.
  const bad = create({ failureIds: () => ["has space"] });
  expect((await bad(item, request("suite"), context())).status).toBe("error");

  // A failing green or repro has no test ids, and red-only kinds do not leak into other steps.
  const green = await create()(item, request("green"), context());
  expect(green).toMatchObject({ status: "failed" });
  expect(green.failureIds).toBeUndefined();
  expect(green.kind).toBeUndefined();
});

test("malformed or mismatched requests never start a sandbox", async () => {
  const execute = create();
  const base = request("green");
  const cases: unknown[] = [
    { ...base, diffSha256: [base.diffSha256[0], "0".repeat(64)] },
    { ...base, diffs: [base.diffs[0], "tampered\n"] },
    { ...base, diffs: [base.diffs[0]], diffSha256: [base.diffSha256[0]] },
    { ...request("baseline"), diffs: ["x"], diffSha256: [sha("x")] },
    { ...base, operation: "repro" },
    { ...base, step: "bogus" },
    { ...base, base: "3".repeat(40) },
    { ...base, base: "nope" },
    { ...base, testPath: "--help" },
    { ...base, testPath: "tests/../../etc/passwd" },
    null,
  ];
  for (const bad of cases) {
    expect(await execute(item, bad as StepRequest, context())).toEqual({
      status: "error",
      evidenceRefs: [],
    });
  }
  expect(source).not.toHaveBeenCalled();
  expect(hasRuns()).toBe(false);
});

test("the test must be independent and the suite must not be the repro", async () => {
  // The same command under another name is not an independent test.
  for (const clash of [
    { ...item, suite: TEST_COMMAND },
    { ...item, repro: TEST_COMMAND },
  ]) {
    for (const step of ["red", "green"] as const) {
      expect((await create()(clash, request(step), context())).status).toBe("error");
    }
  }
  // The command must name the approved test file.
  const missing = create({ testCommand: ["node", "--test", "tests/other.test.js"] });
  expect((await missing(item, request("green"), context())).status).toBe("error");
  // Placeholders are replaced with the approved path.
  const before = runs().length;
  const placeholder = create({ testCommand: TEST_COMMAND_TEMPLATE });
  expect((await placeholder(item, request("green"), context())).status).toBe("passed");
  expect(runs()[before + 1].slice(2)).toEqual(TEST_COMMAND);

  const ambiguous = { ...item, suite: item.repro };
  expect((await create()(ambiguous, request("baseline"), context())).status).toBe("error");
  expect(
    (await create()({ ...item, bad: "3".repeat(40) }, request("baseline"), context())).status,
  ).toBe("error");
});

test("a bad archive, a failed build, or changed case files fail closed", async () => {
  const execute = create();
  const outcomes = async () => [
    await execute(item, request("baseline"), context()),
    await execute(item, request("suite"), context()),
  ];

  source.mockRejectedValue(new Error("patch does not apply"));
  for (const outcome of await outcomes())
    expect(outcome).toEqual({ status: "error", evidenceRefs: [] });

  source.mockImplementation(async (_item, _step, destination) => {
    writeFileSync(destination, Buffer.alloc(100, 1));
  });
  for (const outcome of await outcomes()) expect(outcome.status).toBe("error");

  source.mockImplementation(async (_item, _step, destination) => {
    writeFileSync(join(root, "real.tar"), tar("a", "b"));
    symlinkSync(join(root, "real.tar"), destination);
  });
  for (const outcome of await outcomes()) expect(outcome.status).toBe("error");
  expect(hasRuns()).toBe(false);

  source.mockImplementation(async (_item, _step, destination) => {
    writeFileSync(destination, tar("a", "b"));
  });
  configure({ build: { exitCode: 1 } });
  const broken = await execute(item, request("suite"), context());
  expect(broken).toMatchObject({ status: "error" });
  expect(broken.evidenceRefs).toHaveLength(1);
  expect(runs().map((args) => args[0])).toEqual(["build"]);

  // The approved snapshot of the case files no longer matches its digest.
  configure();
  expect((await execute(item, request("repro"), context())).status).toBe("passed");
  const [snapshot] = readdirSync(join(stateDir, "cases"));
  const saved = join(stateDir, "cases", snapshot, "repro.mjs");
  chmodSync(saved, 0o644);
  writeFileSync(saved, "// tampered");
  const stale = await execute(item, request("repro"), context());
  expect(stale.status).toBe("error");
  expect(stale.diffSha256).toBeUndefined();
});

test("builds are bound to their bytes, step and environment, and never kept", async () => {
  const execute = create();
  let counter = 0;
  source.mockImplementation(async (_item, _step, destination) => {
    counter += 1;
    writeFileSync(destination, tar("marker.txt", `bytes-${counter}`));
  });
  const first = await execute(item, request("green"), context());
  const second = await execute(item, request("green"), context());
  const third = await execute(item, request("repro"), context());
  const evidence = await createEvidenceStore(join(stateDir, "evidence"));
  const commits = new Set<string>();
  for (const outcome of [first, second, third]) {
    for (const ref of outcome.evidenceRefs) {
      const record = await evidence.get(ref);
      expect(record.caseId).toBe(item.caseId);
      expect(record.commit).toMatch(/^[a-f0-9]{40}$/);
      expect(record.commit).not.toBe(item.bad);
      commits.add(`${record.commit}:${record.operation}`);
    }
  }
  // Different bytes or a different step never share a build identity.
  expect(commits.size).toBe(6);
  expect(await evidence.get(first.evidenceRefs[1])).toMatchObject({
    ...{ operation: "suite", command: TEST_COMMAND },
  });
  expect(await evidence.get(third.evidenceRefs[1])).toMatchObject({
    ...{ operation: "repro", command: item.repro },
  });
  expect(archives()).toEqual([]);
  expect(readdirSync(join(stateDir, "tmp", "run-1"))).toEqual([]);
});

test("cancellation and timeouts are reported as such", async () => {
  const execute = create();
  const controller = new AbortController();
  controller.abort();
  expect(await execute(item, request("red"), context({ signal: controller.signal }))).toEqual({
    status: "cancelled",
    evidenceRefs: [],
  });
  expect(
    (await execute(item, request("red"), context({ deadlineMs: Date.now() - 1 }))).status,
  ).toBe("timeout");
  expect(hasRuns()).toBe(false);

  expect((await execute(item, request("baseline"), context())).status).toBe("passed");
  configure({ run: { hang: true } });
  const slow = await execute(item, request("suite"), context({ deadlineMs: Date.now() + 1500 }));
  expect(slow.status).toBe("timeout");
  expect(slow.evidenceRefs).toHaveLength(2);
  expect(slow.diffSha256).toBeUndefined();

  const live = new AbortController();
  const stopped = execute(item, request("suite"), context({ signal: live.signal }));
  setTimeout(() => live.abort(), 600);
  expect((await stopped).status).toBe("cancelled");
  expect(archives()).toEqual([]);
});

test("rejects unusable options and propagates infrastructure failures", async () => {
  const bad: Partial<StepExecutorOptions>[] = [
    { runId: "../escape" },
    { stateDir: "" },
    { testCommand: [] },
    { testCommand: ["node", " --test"] },
    { failureSignature: "  " },
    { source: undefined },
  ];
  for (const options of bad) expect(() => create(options as StepExecutorOptions)).toThrow();

  // Docker being down is not evidence about the patch: it propagates, and a later call recovers.
  configure({ down: true });
  const execute = create();
  await expect(execute(item, request("baseline"), context())).rejects.toThrow(/Docker/);
  configure();
  expect((await execute(item, request("baseline"), context())).status).toBe("passed");
});
