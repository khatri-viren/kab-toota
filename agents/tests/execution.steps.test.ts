// Docker-free: a fake `docker` client records the tree it received and replays configured output.
// No target command runs.

import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { RegressionCase } from "../../contracts/index.js";
import { createDockerExecutor, type DockerExecutor } from "../src/execution/executor.js";
import { applyDiff, parseDiff } from "../src/execution/patch.js";
import {
  BUILD_FAILED_ID,
  createStepRunner,
  failureIds,
  RepairConfig,
  redKind,
  type StepRunnerOptions,
} from "../src/execution/steps.js";
import { ExecutionEvidence } from "../src/execution/types.js";
import { outcomeSchema, type StepRequest } from "../src/verifier/index.js";

const FAKE = `#!${process.execPath}
const fs = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(join(__dirname, "config.json")));
const containers = join(__dirname, "containers");
const file = (name) => join(containers, name);
fs.appendFileSync(join(__dirname, "calls"), JSON.stringify({ args }) + "\\n");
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
  for (const name of args.filter((arg) => !arg.startsWith("-")).slice(1)) fs.rmSync(file(name));
} else if (args[0] === "run") {
  const name = args[args.indexOf("--name") + 1];
  const at = args.indexOf("-c");
  const nonce = args[at + 3];
  const marker = args[at + 6];
  const labels = args.filter((_, index) => args[index - 1] === "--label");
  fs.writeFileSync(file(name), labels.join("\\n"));
  const runs = join(__dirname, "runs");
  const count = (fs.existsSync(runs) ? Number(fs.readFileSync(runs, "utf8")) : 0) + 1;
  fs.writeFileSync(runs, String(count));
  const chunks = [];
  process.stdin.on("data", (chunk) => chunks.push(chunk));
  process.stdin.on("end", () => {
    fs.writeFileSync(join(__dirname, "received"), Buffer.concat(chunks));
    const finish = (code) => {
      fs.rmSync(file(name), { force: true });
      process.exitCode = code;
    };
    if (count <= (config.failRuns ?? 0)) return finish(125);
    process.stderr.write(nonce + " ready\\n");
    process.stdout.write(config.stdout ?? "");
    if (config.buildFails) {
      process.stderr.write("\\n" + marker + " build failed\\n");
      return finish(config.exitCode ?? 2);
    }
    if (!config.hang) return finish(config.exitCode ?? 0);
    const timer = setInterval(() => {
      if (fs.existsSync(file(name))) return;
      clearInterval(timer);
      finish(137);
    }, 10);
  });
}
`;

const base = "b".repeat(40);
const manifest: RegressionCase = {
  schemaVersion: 1,
  caseId: "case-1",
  repository: "fixture:none",
  good: "1".repeat(40),
  bad: base,
  runtime: "node@24.8.0",
  build: ["npm", "run", "build"],
  repro: ["node", "/case/repro.mjs"],
  suite: ["npm", "test"],
  failureSignature: "boom",
  timeoutMs: 20_000,
};
const repair: RepairConfig = {
  source: "src/lib.js",
  test: "tests/lib.test.js",
  testCommand: ["node", "node_modules/mocha/bin/_mocha", "--reporter", "spec", "{test}"],
};
const image = `sha256:${"c".repeat(64)}`;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

interface Entry {
  name: string;
  type?: "0" | "2" | "5" | "g";
  mode?: number;
  data?: string;
  link?: string;
}

function tarOf(entries: Entry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const {
    name,
    type = "0",
    mode = type === "5" ? 0o755 : 0o644,
    data = "",
    link,
  } of entries) {
    const body = Buffer.from(data);
    const header = Buffer.alloc(512);
    header.write(name, 0);
    header.write(`${mode.toString(8).padStart(7, "0")}\0`, 100);
    header.write("0000000\0" + "0000000\0", 108);
    header.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
    header.write(`${"14000000000"}\0        ${type}`, 136);
    if (link) header.write(link, 157);
    header.write("ustar\x0000", 257);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

/** Entries of a tar, checking every header checksum. */
function entriesOf(tar: Buffer): Required<Omit<Entry, "link">>[] {
  const entries: Required<Omit<Entry, "link">>[] = [];
  for (let offset = 0; offset + 512 <= tar.length; ) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const stored = Number.parseInt(header.toString("latin1", 148, 156), 8);
    const blank = Buffer.from(header);
    blank.fill(0x20, 148, 156);
    expect(blank.reduce((total, byte) => total + byte, 0)).toBe(stored);
    const text = (from: number, length: number) =>
      header.toString("utf8", from, from + length).replace(/\0.*$/s, "");
    const size = Number.parseInt(text(124, 12), 8);
    const prefix = text(345, 155);
    entries.push({
      name: prefix ? `${prefix}/${text(0, 100)}` : text(0, 100),
      type: (text(156, 1) || "0") as "0",
      mode: Number.parseInt(text(100, 8), 8),
      data: tar.toString("utf8", offset + 512, offset + 512 + size),
    });
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return entries;
}

const sourceText = "export function add(a, b) {\n  return a - b;\n}\n";
const testText = 'import { add } from "../src/lib.js";\n// tests\n';
const baseEntries: Entry[] = [
  // git archive starts with a global header, which must pass through untouched.
  { name: "pax_global_header", type: "g", data: `52 comment=${"b".repeat(40)}\n` },
  { name: "src/", type: "5" },
  { name: "src/lib.js", data: sourceText, mode: 0o755 },
  { name: "tests/", type: "5" },
  { name: "tests/lib.test.js", data: testText },
  { name: "tests/link.test.js", type: "2", link: "../src/lib.js" },
  { name: "linked", type: "2", link: "tests" },
  { name: "package.json", data: "{}\n" },
];

const testDiff = [
  "diff --git a/tests/lib.test.js b/tests/lib.test.js",
  "--- a/tests/lib.test.js",
  "+++ b/tests/lib.test.js",
  "@@ -1,2 +1,3 @@",
  ' import { add } from "../src/lib.js";',
  " // tests",
  '+if (add(1, 2) !== 3) throw new Error("wrong");',
  "",
].join("\n");
const implementationDiff = [
  "diff --git a/src/lib.js b/src/lib.js",
  "--- a/src/lib.js",
  "+++ b/src/lib.js",
  "@@ -1,3 +1,3 @@",
  " export function add(a, b) {",
  "-  return a - b;",
  "+  return a + b;",
  " }",
  "",
].join("\n");
const newFileDiff = (path: string) =>
  [
    `diff --git a/${path} b/${path}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${path}`,
    "@@ -0,0 +1,2 @@",
    '+import "../src/lib.js";',
    "+// new",
    "",
  ].join("\n");

const mochaRed = [
  "",
  "  add",
  "    1) adds",
  "",
  "  0 passing (4ms)",
  "  1 failing",
  "",
  "  1) add",
  "       adds:",
  "     AssertionError [ERR_ASSERTION]: -1 == 3",
  "      at Context.<anonymous> (tests/lib.test.js:3:10)",
  "",
].join("\n");
const mochaSuite = [
  "  12 passing (20ms)",
  "  2 failing",
  "",
  "  1) math",
  "       add",
  "         adds numbers:",
  "     Error: 1) not a title:",
  "      at x (src/lib.js:1:1)",
  "",
  "  2) top-level test:",
  "     TypeError: nope",
  "",
].join("\n");

let root: string;
let executor: DockerExecutor;
let sourceTar: Buffer;
let sourceCalls: number;

function configure(config: Record<string, unknown> = {}): void {
  writeFileSync(
    join(root, "fake/config.json"),
    JSON.stringify({ host: "unix:///fake.sock", image, ...config }),
  );
}

function runner(options: Partial<StepRunnerOptions> = {}) {
  return createStepRunner({
    executor,
    runId: "run-1",
    source: async (item, commit, destination) => {
      sourceCalls++;
      expect([item.caseId, commit]).toEqual([manifest.caseId, base]);
      writeFileSync(destination, sourceTar);
    },
    repair: () => repair,
    ...options,
  });
}

function request(step: StepRequest["step"], diffs: string[] = []): StepRequest {
  const operation = {
    baseline: "suite",
    red: "test",
    green: "test",
    repro: "repro",
    suite: "suite",
  };
  return {
    step,
    operation: operation[step] as StepRequest["operation"],
    base,
    testPath: repair.test,
    diffs,
    diffSha256: diffs.map(sha256),
  };
}

const context = (deadlineMs = Date.now() + 20_000, signal = new AbortController().signal) => ({
  deadlineMs,
  signal,
});

const runs = () =>
  readFileSync(join(root, "fake/calls"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line).args as string[])
    .filter((args) => args[0] === "run");
const received = () => entriesOf(readFileSync(join(root, "fake/received")));
const evidenceFiles = () => readdirSync(join(root, "state/evidence"));
const run = async (step: StepRequest["step"], diffs: string[] = [], options = {}) => {
  const outcome = await runner(options)(manifest, request(step, diffs), context());
  expect(outcomeSchema.parse(outcome)).toEqual(outcome);
  return outcome;
};

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "kab-steps-")));
  mkdirSync(join(root, "fake/containers"), { recursive: true });
  writeFileSync(join(root, "fake/docker.cjs"), FAKE);
  chmodSync(join(root, "fake/docker.cjs"), 0o755);
  writeFileSync(join(root, "fake/calls"), "");
  configure();
  sourceTar = tarOf(baseEntries);
  sourceCalls = 0;
  executor = await createDockerExecutor({
    stateDir: join(root, "state"),
    source: async () => {
      throw new Error("The step runner must not build through execute");
    },
    docker: join(root, "fake/docker.cjs"),
  });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("diff application", () => {
  test("red applies the test alone and runs the configured test command", async () => {
    configure({ stdout: mochaRed, exitCode: 1 });
    const outcome = await run("red", [testDiff]);
    expect(outcome).toMatchObject({ status: "failed", kind: "expected" });
    expect(outcome.diffSha256).toEqual([sha256(testDiff)]);

    const [args] = runs();
    const at = args.indexOf("-c");
    const marker = args[at + 6];
    expect(marker).toMatch(/^[a-f0-9]{32}$/);
    expect(args.slice(at + 4)).toEqual([
      ...["check", "0", marker, "3", ...manifest.build],
      ...["node", "node_modules/mocha/bin/_mocha", "--reporter", "spec", repair.test],
    ]);
    expect(args).toContain("--network");
    expect(args[args.indexOf("--network") + 1]).toBe("none");

    const tree = received();
    expect(tree.map(({ name }) => name)).toEqual(baseEntries.map(({ name }) => name));
    const test = tree.find(({ name }) => name === repair.test);
    expect(test?.data).toBe(`${testText}if (add(1, 2) !== 3) throw new Error("wrong");\n`);
    expect(tree.find(({ name }) => name === repair.source)).toMatchObject({
      data: sourceText,
      mode: 0o755,
    });

    const record = await executor.evidence.get(outcome.evidenceRefs[0]);
    expect(record).toMatchObject({
      operation: "test",
      commit: base,
      diffSha256: [sha256(testDiff)],
      buildFailed: false,
      exitCode: 1,
      output: mochaRed,
    });
    expect(record.command.at(-1)).toBe(repair.test);
  });

  test("green applies both diffs in order and keeps file modes", async () => {
    const outcome = await run("green", [testDiff, implementationDiff]);
    expect(outcome).toEqual({
      status: "passed",
      diffSha256: [sha256(testDiff), sha256(implementationDiff)],
      evidenceRefs: [expect.stringMatching(/^[a-f0-9]{64}$/)],
    });
    const source = received().find(({ name }) => name === repair.source);
    expect(source).toMatchObject({ data: sourceText.replace("a - b", "a + b"), mode: 0o755 });
  });

  test("repro and suite run the manifest's commands on the patched tree", async () => {
    await run("repro", [testDiff, implementationDiff]);
    await run("suite", [testDiff, implementationDiff]);
    const [repro, suite] = runs().map((args) => args.slice(args.indexOf("-c") + 8));
    expect(repro).toEqual([...manifest.build, ...manifest.repro]);
    expect(suite).toEqual([...manifest.build, ...manifest.suite]);
  });

  test("a new test file is created with its directories, but only at the test path", async () => {
    const path = "tests/unit/new.test.js";
    const custom = { ...repair, test: path };
    // The request's test path must match the configured one.
    const mismatched = await run("red", [newFileDiff(path)], { repair: () => custom });
    expect(mismatched).toEqual({ status: "error", evidenceRefs: [] });

    const created = await runner({ repair: () => custom })(
      manifest,
      { ...request("red", [newFileDiff(path)]), testPath: path },
      context(),
    );
    expect(created.status).toBe("passed");
    const tree = received();
    expect(tree.slice(-2)).toMatchObject([
      { name: "tests/unit/", type: "5", mode: 0o755 },
      { name: path, type: "0", mode: 0o644, data: 'import "../src/lib.js";\n// new\n' },
    ]);
    expect(tree.filter(({ name }) => name.startsWith("tests/") && name.endsWith("/"))).toHaveLength(
      2,
    );

    // Creating a file that exists, or creating the source, is refused.
    expect(await run("red", [newFileDiff(repair.test)])).toEqual({
      status: "error",
      evidenceRefs: [],
    });
    const sourceCreate = newFileDiff(repair.source);
    expect(await run("green", [testDiff, sourceCreate])).toEqual({
      status: "error",
      evidenceRefs: [],
    });
  });

  const refusals: Record<string, () => { diffs: string[]; hashes?: string[]; config?: object }> = {
    "another path": () => ({
      diffs: [implementationDiff.replaceAll("src/lib.js", "src/other.js")],
    }),
    "package.json": () => ({
      diffs: [implementationDiff.replaceAll("src/lib.js", "package.json")],
    }),
    "a symlink at the test path": () => ({
      diffs: [testDiff.replaceAll("lib.test.js", "link.test.js")],
      config: { ...repair, test: "tests/link.test.js" },
    }),
    "a path through a symlinked directory": () => ({
      diffs: [newFileDiff("linked/lib.test.js")],
      config: { ...repair, test: "linked/lib.test.js" },
    }),
    "a directory": () => ({
      diffs: [newFileDiff("tests")],
      config: { ...repair, test: "tests" },
    }),
    traversal: () => ({ diffs: [testDiff.replace("+++ b/tests/", "+++ b/tests/../tests/")] }),
    "an absolute path": () => ({ diffs: [testDiff.replace("+++ b/", "+++ /")] }),
    "a hash mismatch": () => ({ diffs: [testDiff], hashes: [sha256(implementationDiff)] }),
    "a missing hash": () => ({ diffs: [testDiff], hashes: [] }),
    "a hunk that does not apply": () => ({ diffs: [testDiff.replace(" // tests", " // other")] }),
    "a hunk at the wrong line": () => ({ diffs: [testDiff.replace("-1,2 +1,3", "-2,2 +2,3")] }),
    "wrong hunk counts": () => ({ diffs: [testDiff.replace("-1,2 +1,3", "-1,2 +1,4")] }),
    "a second file": () => ({ diffs: [testDiff + implementationDiff] }),
    "a rename": () => ({
      diffs: [testDiff.replace("b/tests/lib.test.js\n---", "b/tests/x.test.js\n---")],
    }),
    "a no-newline marker": () => ({ diffs: [`${testDiff}\\ No newline at end of file\n`] }),
    "an invalid repair config": () => ({
      diffs: [testDiff],
      config: { ...repair, testCommand: ["node", "tests/lib.test.js"] },
    }),
  };

  test.each(Object.keys(refusals))("refuses %s without running anything", async (name) => {
    const { diffs, hashes, config } = refusals[name]();
    const step = request("red", diffs);
    if (hashes) step.diffSha256 = hashes;
    if (config) step.testPath = (config as RepairConfig).test;
    const outcome = await runner({ repair: () => (config ?? repair) as RepairConfig })(
      manifest,
      step,
      context(),
    );
    expect(outcome).toEqual({ status: "error", evidenceRefs: [] });
    expect(runs()).toEqual([]);
    expect(evidenceFiles()).toEqual([]);
  });

  test("refuses mismatched requests without running anything", async () => {
    const step = runner();
    const refused = { status: "error", evidenceRefs: [] };
    expect(
      await step(manifest, { ...request("red", [testDiff]), testPath: "x.js" }, context()),
    ).toEqual(refused);
    expect(
      await step(manifest, { ...request("red", [testDiff]), operation: "suite" }, context()),
    ).toEqual(refused);
    expect(await step(manifest, { ...request("red"), base: "HEAD" }, context())).toEqual(refused);
    const three = request("green", [testDiff, implementationDiff, testDiff]);
    expect(await step(manifest, three, context())).toEqual(refused);
    expect(await runner({ repair: () => undefined })(manifest, request("red"), context())).toEqual(
      refused,
    );
    expect(runs()).toEqual([]);
    expect(sourceCalls).toBe(0);
  });
});

describe("classification", () => {
  test("red failures: expected, setup or other", async () => {
    const kind = async (config: Record<string, unknown>) => {
      configure(config);
      const outcome = await run("red", [testDiff]);
      expect(outcome.status).toBe("failed");
      expect(outcome.failureIds).toBeUndefined();
      return outcome.kind;
    };
    expect(await kind({ stdout: mochaRed, exitCode: 1 })).toBe("expected");
    expect(await kind({ stdout: mochaRed, buildFails: true })).toBe("setup");
    expect(await kind({ stdout: "Error: Cannot find module 'x'\n", exitCode: 1 })).toBe("setup");
    const syntax = `SyntaxError: Unexpected token\n${mochaRed}`;
    expect(await kind({ stdout: syntax, exitCode: 1 })).toBe("setup");
    expect(await kind({ stdout: mochaRed, exitCode: 127 })).toBe("setup");
    expect(await kind({ stdout: mochaRed, exitCode: 137 })).toBe("other");
    expect(await kind({ stdout: "  0 failing\n", exitCode: 1 })).toBe("other");
    // A load error reported inside a failing test's details is still the test failing.
    const inside = `${mochaRed}     Error: Cannot find module 'y'\n`;
    expect(await kind({ stdout: inside, exitCode: 1 })).toBe("expected");
  });

  test("a passing red step is reported as passed for the Verifier to reject", async () => {
    configure({ stdout: "  1 passing\n" });
    expect(await run("red", [testDiff])).toMatchObject({ status: "passed" });
  });

  test("green and repro failures carry no kind, even when the build failed", async () => {
    configure({ buildFails: true });
    const green = await run("green", [testDiff, implementationDiff]);
    expect(green).toEqual({
      status: "failed",
      diffSha256: [sha256(testDiff), sha256(implementationDiff)],
      evidenceRefs: [expect.any(String)],
    });
    const record = await executor.evidence.get(green.evidenceRefs[0]);
    expect(record.buildFailed).toBe(true);
    expect(record.output).not.toContain("build failed");
    configure({ stdout: "boom\n", exitCode: 1 });
    const repro = await run("repro", [testDiff, implementationDiff]);
    expect(repro.status).toBe("failed");
    expect(repro).not.toHaveProperty("kind");
  });

  test("baseline and suite failures carry stable failure ids", async () => {
    configure({ stdout: mochaSuite, exitCode: 2 });
    const baseline = await run("baseline");
    const suite = await run("suite", [testDiff, implementationDiff]);
    expect(baseline).toEqual({
      status: "failed",
      failureIds: [
        sha256("math\nadd\nadds numbers").slice(0, 32),
        sha256("top-level test").slice(0, 32),
      ],
      diffSha256: [],
      evidenceRefs: [expect.any(String)],
    });
    expect(suite.failureIds).toEqual(baseline.failureIds);

    configure({ buildFails: true });
    expect((await run("suite", [testDiff, implementationDiff])).failureIds).toEqual([
      BUILD_FAILED_ID,
    ]);
  });

  test("a suite failure without parseable titles is an error, not invented ids", async () => {
    for (const stdout of ["Segmentation fault\n", "  2 failing\n\n  1) only one:\n     x\n"]) {
      configure({ stdout, exitCode: 1 });
      const outcome = await run("suite", [testDiff, implementationDiff]);
      expect(outcome).toEqual({ status: "error", evidenceRefs: [expect.any(String)] });
    }
  });
});

describe("time and failures", () => {
  test("an expired deadline or aborted signal starts nothing", async () => {
    const step = runner();
    const late = await step(manifest, request("red", [testDiff]), context(Date.now() - 1));
    expect(late).toEqual({ status: "timeout", evidenceRefs: [expect.any(String)] });
    const aborted = await step(
      manifest,
      request("red", [testDiff]),
      context(Date.now() + 20_000, AbortSignal.abort()),
    );
    expect(aborted).toEqual({ status: "cancelled", evidenceRefs: [expect.any(String)] });
    expect(runs()).toEqual([]);
  });

  test("a running step is stopped at the deadline or on cancellation", async () => {
    configure({ hang: true, stdout: "partial" });
    const step = runner();
    const late = await step(manifest, request("suite"), context(Date.now() + 700));
    expect(late.status).toBe("timeout");
    expect((await executor.evidence.get(late.evidenceRefs[0])).output).toBe("partial");

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 500);
    const cancelled = await step(
      manifest,
      request("green", [testDiff, implementationDiff]),
      context(Date.now() + 20_000, controller.signal),
    );
    expect(cancelled.status).toBe("cancelled");
    expect(readdirSync(join(root, "fake/containers"))).toEqual([]);
  });

  test("an unavailable sandbox is retried once, then reported as an error", async () => {
    configure({ failRuns: 1 });
    expect((await run("green", [testDiff, implementationDiff])).status).toBe("passed");
    expect(runs()).toHaveLength(2);

    rmSync(join(root, "fake/runs"));
    configure({ failRuns: 2 });
    expect(await run("green", [testDiff, implementationDiff])).toEqual({
      status: "error",
      evidenceRefs: [],
    });
    expect(runs()).toHaveLength(4);

    sourceCalls = 0;
    const broken = runner({
      source: async () => {
        sourceCalls++;
        throw new Error("disk full");
      },
    });
    expect(await broken(manifest, request("red", [testDiff]), context())).toEqual({
      status: "error",
      evidenceRefs: [],
    });
    expect(sourceCalls).toBe(2);
    expect(runs()).toHaveLength(4);
  });

  test("temporary files are removed", async () => {
    await run("green", [testDiff, implementationDiff]);
    expect(readdirSync(join(root, "state/tmp/run-1"))).toEqual([]);
    expect(existsSync(join(root, "state/builds"))).toBe(true);
    expect(readdirSync(join(root, "state/builds"))).toEqual([]);
  });
});

describe("pure helpers", () => {
  test("hunks apply exactly, at their stated position", () => {
    const targets = { source: "a.js", test: "t.js" };
    const diff = (header: string, body: string[]) =>
      parseDiff(["--- a/a.js", "+++ b/a.js", header, ...body, ""].join("\n"), targets);
    const text = "1\n2\n3\n4\n5\n";
    expect(applyDiff(text, diff("@@ -2,0 +3,1 @@", ["+x"]))).toBe("1\n2\nx\n3\n4\n5\n");
    expect(applyDiff(text, diff("@@ -5 +4,0 @@", ["-5"]))).toBe("1\n2\n3\n4\n");
    expect(() => applyDiff(text, diff("@@ -3,1 +3,1 @@", ["-2", "+x"]))).toThrow(/apply/);
    expect(() => applyDiff(text, diff("@@ -2,1 +3,1 @@", ["-2", "+x"]))).toThrow(/position/);
    expect(() => applyDiff("1\n2", diff("@@ -2,1 +2,1 @@", ["-2", "+x"]))).toThrow(/newline/);
    expect(applyDiff("1\n2", diff("@@ -1,1 +1,1 @@", ["-1", "+x"]))).toBe("x\n2");
    expect(() => diff("@@ -2,1 +2,1 @@", [" 2"])).toThrow(/changes nothing/);
  });

  test("failure ids are parsed only from complete mocha listings", () => {
    expect(failureIds(mochaSuite)).toHaveLength(2);
    expect(failureIds(`\u001b[31m${mochaSuite}\u001b[0m`)).toEqual(failureIds(mochaSuite));
    expect(failureIds("  3 passing\n")).toBeUndefined();
    const twice = `${mochaSuite}${mochaSuite}`;
    expect(failureIds(twice)).toEqual(failureIds(mochaSuite));
    expect(redKind({ exitCode: 1, output: mochaRed })).toBe("expected");
    expect(redKind({ exitCode: 1, output: "\r\n \n\t1 failing\n" })).toBe("expected");
    expect(redKind({ exitCode: 1, output: "found 1 failing\n" })).toBe("setup");
  });

  test("repair configs need plain, distinct paths and a {test} argument", () => {
    expect(RepairConfig.safeParse(repair).success).toBe(true);
    for (const bad of [
      { ...repair, source: "../x.js" },
      { ...repair, test: "/abs.js" },
      { ...repair, test: repair.source },
      { ...repair, testCommand: ["node"] },
      { ...repair, extra: true },
    ]) {
      expect(RepairConfig.safeParse(bad).success).toBe(false);
    }
  });

  test("evidence written before patched checks existed still parses", () => {
    const old = {
      schemaVersion: 1,
      caseId: "case-1",
      commit: base,
      operation: "repro",
      command: ["true"],
      environment: "e".repeat(64),
      exitCode: 0,
      signal: null,
      timedOut: false,
      cancelled: false,
      durationMs: 1,
      output: "",
      outputTruncated: false,
    };
    expect(ExecutionEvidence.parse(old)).toEqual(old);
  });
});
