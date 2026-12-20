// Offline: real temporary Git repositories, a fake docker client and a fake scanner. No Docker
// engine, network, model or credential is used and no target command runs.
import { execFileSync } from "node:child_process";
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
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { RegressionCase } from "../../contracts/index.js";
import { submissionKey, type Target, type TargetScanner } from "../src/integrations/sonar/index.js";
import {
  createLiveServices,
  createSourceWriter,
  LIVE_SERVICES_ID,
  type LiveCase,
  type LiveServicesOptions,
  type ProposalDiffs,
} from "../src/runtime/services.js";
import type { StepName, StepRequest } from "../src/verifier/index.js";

const ENV = {
  PATH: process.env.PATH,
  LC_ALL: "C",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

function git(cwd: string, args: string[], input?: string, env: Record<string, string> = {}) {
  const stdio = "pipe" as const;
  const options = { cwd, input, stdio, encoding: "utf8" as const, env: { ...ENV, ...env } };
  return execFileSync("git", args, options);
}

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const digestOf = (base: string, diffs: ProposalDiffs) =>
  sha(JSON.stringify([base, sha(diffs.test), sha(diffs.implementation)]));

const SOURCE = "src/lib.js";
const TEST = "tests/lib.test.js";
const OTHER = "src/other.js";
const FILES: Record<string, string> = {
  [SOURCE]: "export function add(a, b) {\n  return a - b;\n}\n",
  [TEST]: 'import { add } from "../src/lib.js";\nadd(1, 1);\n',
  [OTHER]: "export const other = 1;\n",
  "README.md": "# target\n",
};
const FIXED: Record<string, string> = {
  [SOURCE]: "export function add(a, b) {\n  return a + b;\n}\n",
  [TEST]:
    'import { add } from "../src/lib.js";\nif (add(1, 1) !== 2) throw new Error("expected 2");\n',
  [OTHER]: "export const other = 2;\n",
};

let root: string;
let scratch: string;
let work: string;
let mirror: string;
let bad: string;
let item: RegressionCase;

/** A unified diff in the Fixer's format (no `index` line), taken from the work repository. */
function diffOf(path: string, content: string): string {
  writeFileSync(join(work, path), content);
  const out = git(work, ["diff", "--no-color", "--", path]);
  git(work, ["checkout", "--quiet", "--", path]);
  return out
    .split("\n")
    .filter((row) => !row.startsWith("index "))
    .join("\n");
}

let diffs: ProposalDiffs;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "kab-live-svc-")));
  scratch = join(root, "scratch");
  mkdirSync(scratch);
  work = join(root, "work");
  mkdirSync(work);
  git(work, ["init", "--quiet", "--initial-branch=main"]);
  const write = (files: Record<string, string>) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(work, path, ".."), { recursive: true });
      writeFileSync(join(work, path), content);
    }
    git(work, ["add", "-A"]);
  };
  write({ ...FILES, "README.md": "# old\n" });
  git(work, ["commit", "--quiet", "-m", "good"]);
  const good = git(work, ["rev-parse", "HEAD"]).trim();
  write(FILES);
  git(work, ["commit", "--quiet", "-m", "bad"]);
  bad = git(work, ["rev-parse", "HEAD"]).trim();
  mirror = join(root, "mirror.git");
  git(root, ["clone", "--quiet", "--bare", work, mirror]);
  item = {
    schemaVersion: 1,
    caseId: "case-1",
    repository: "example.com/org/repo",
    good,
    bad,
    runtime: "node@24.8.0",
    build: ["npm", "run", "build"],
    repro: ["node", "/case/repro.mjs"],
    suite: ["npm", "test"],
    failureSignature: "expected 2, received 0",
    timeoutMs: 20_000,
  };
  diffs = { test: diffOf(TEST, FIXED[TEST]), implementation: diffOf(SOURCE, FIXED[SOURCE]) };
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const CASE: LiveCase = {
  source: SOURCE,
  test: TEST,
  project: "target-proj",
  testCommand: ["node", "--test", "{test}"],
  failureSignature: "expected 2, received 0",
};
const scratchEntries = () => readdirSync(scratch);

function options(overrides: Partial<LiveServicesOptions> = {}): LiveServicesOptions {
  return {
    runId: "run-1",
    stateDir: join(root, "state"),
    caseFiles: () => join(root, "case"),
    cases: { "case-1": CASE },
    mirror: () => mirror,
    diffs: () => diffs,
    tmpDir: scratch,
    ...overrides,
  };
}

function step(name: StepName, set: ProposalDiffs = diffs): StepRequest {
  const patches = {
    baseline: [],
    red: [set.test],
    green: [set.test, set.implementation],
    repro: [set.test, set.implementation],
    suite: [set.test, set.implementation],
  }[name];
  const operation = {
    baseline: "suite",
    red: "test",
    green: "test",
    repro: "repro",
    suite: "suite",
  }[name] as StepRequest["operation"];
  return {
    ...{ step: name, operation, base: bad, testPath: TEST },
    ...{ diffs: patches, diffSha256: patches.map(sha) },
  };
}

const writer = () =>
  createSourceWriter({ mirror: () => mirror, approved: () => CASE, tmpDir: scratch });
const file = (tar: string, path: string) =>
  execFileSync("tar", ["-xOf", tar, path], { encoding: "utf8" });
const names = (tar: string) =>
  execFileSync("tar", ["-tf", tar], { encoding: "utf8" }).split("\n").filter(Boolean).sort();

/** The candidate, computed without this module: same tree, parent, identity and date. */
function expectedCandidate(set: ProposalDiffs): string {
  const index = join(root, "expected-index");
  const env = { GIT_INDEX_FILE: index };
  git(work, ["read-tree", bad], undefined, env);
  for (const diff of [set.test, set.implementation]) {
    git(work, ["apply", "--cached"], diff, env);
  }
  const tree = git(work, ["write-tree"], undefined, env).trim();
  const date = "946684800 +0000";
  const person = { NAME: "kab-toota", EMAIL: "candidate@kab-toota.invalid", DATE: date };
  const identity = Object.fromEntries(
    ["AUTHOR", "COMMITTER"].flatMap((who) =>
      Object.entries(person).map(([key, value]) => [`GIT_${who}_${key}`, value]),
    ),
  );
  const args = ["commit-tree", tree, "-p", bad, "-m", "kab-toota candidate"];
  return git(work, args, undefined, identity).trim();
}

// ---------------------------------------------------------------------------------------------
// plan

test("plan returns the approved files, project and a candidate computed from bad plus the diffs", () => {
  const services = createLiveServices(options());
  const digest = digestOf(bad, diffs);
  const plan = services.plan(item, digest);
  expect(plan).toMatchObject({ source: SOURCE, test: TEST, project: "target-proj" });
  expect(plan.candidate).toMatch(/^[a-f0-9]{40}$/);
  expect(plan.candidate).not.toBe(bad);
  expect(plan.candidate).toBe(expectedCandidate(diffs));
  // The decision is remembered, and nothing is left behind.
  expect(services.plan(item, digest)).toEqual(plan);
  expect(scratchEntries()).toEqual([]);
});

test("the candidate is deterministic for the bad commit and the diffs, and nothing else", () => {
  const first = createLiveServices(options()).plan(item, digestOf(bad, diffs));
  // Another instance, another temporary directory, another clone of the mirror, later in time.
  const other = join(root, "mirror2.git");
  git(root, ["clone", "--quiet", "--bare", work, other]);
  const second = createLiveServices(
    options({ mirror: () => other, tmpDir: join(root, "scratch2") }),
  ).plan(item, digestOf(bad, diffs));
  expect(second.candidate).toBe(first.candidate);

  const changed: ProposalDiffs = {
    test: diffs.test,
    implementation: diffOf(SOURCE, "export function add(a, b) {\n  return b + a;\n}\n"),
  };
  const third = createLiveServices(options({ diffs: () => changed })).plan(
    item,
    digestOf(bad, changed),
  );
  expect(third.candidate).toMatch(/^[a-f0-9]{40}$/);
  expect(third.candidate).not.toBe(first.candidate);
});

test("plan refuses diffs that do not belong to the digest", () => {
  const services = createLiveServices(options());
  expect(() => services.plan(item, "0".repeat(64))).toThrow(/digest/);
  expect(() => services.plan(item, "not-a-digest")).toThrow();
  const tampered = { ...diffs, implementation: `${diffs.implementation}+extra\n` };
  const swapped = createLiveServices(options({ diffs: () => tampered }));
  expect(() => swapped.plan(item, digestOf(bad, diffs))).toThrow(/digest/);
  const missing = createLiveServices(options({ diffs: () => undefined }));
  expect(() => missing.plan(item, digestOf(bad, diffs))).toThrow(/digest/);
  expect(() => services.plan({ ...item, caseId: "unknown" }, digestOf(bad, diffs))).toThrow();
  expect(scratchEntries()).toEqual([]);
});

test("diffs outside the approved files never become a candidate", () => {
  const outside: ProposalDiffs = {
    test: diffs.test,
    implementation: diffOf(OTHER, FIXED[OTHER]),
  };
  const services = createLiveServices(options({ diffs: () => outside }));
  const plan = services.plan(item, digestOf(bad, outside));
  expect(plan).toMatchObject({ source: SOURCE, test: TEST, candidate: null });
  expect(scratchEntries()).toEqual([]);
});

test("a mirror that lacks the pinned commit is an environment fault, not a refusal", () => {
  const empty = join(root, "empty.git");
  git(root, ["init", "--quiet", "--bare", empty]);
  const services = createLiveServices(options({ mirror: () => empty }));
  expect(() => services.plan(item, digestOf(bad, diffs))).toThrow(/pinned commit/);
  // Neither a checkout nor a missing directory is a mirror.
  const checkout = createLiveServices(options({ mirror: () => work }));
  expect(() => checkout.plan(item, digestOf(bad, diffs))).toThrow(/mirror/);
  const absent = createLiveServices(options({ mirror: () => join(root, "absent.git") }));
  expect(() => absent.plan(item, digestOf(bad, diffs))).toThrow(/mirror/);
  expect(scratchEntries()).toEqual([]);
});

// ---------------------------------------------------------------------------------------------
// source writer

test("each step's archive is bad plus exactly the requested diffs", async () => {
  const expected: Record<string, [string, string]> = {
    baseline: [FILES[TEST], FILES[SOURCE]],
    red: [FIXED[TEST], FILES[SOURCE]],
    green: [FIXED[TEST], FIXED[SOURCE]],
    repro: [FIXED[TEST], FIXED[SOURCE]],
    suite: [FIXED[TEST], FIXED[SOURCE]],
  };
  for (const name of ["baseline", "red", "green", "repro", "suite"] as const) {
    const destination = join(root, `${name}.tar`);
    await writer()(item, step(name), destination);
    expect(file(destination, TEST)).toBe(expected[name][0]);
    expect(file(destination, SOURCE)).toBe(expected[name][1]);
    // Nothing else changed, and nothing was added.
    expect(file(destination, OTHER)).toBe(FILES[OTHER]);
    expect(file(destination, "README.md")).toBe(FILES["README.md"]);
    expect(names(destination)).toEqual([
      "README.md",
      "src/",
      "src/lib.js",
      "src/other.js",
      "tests/",
      "tests/lib.test.js",
    ]);
    expect(scratchEntries()).toEqual([]);
  }
  // The archive of the last step is the candidate's tree, byte for byte.
  const again = join(root, "again.tar");
  await writer()(item, step("green"), again);
  expect(readFileSync(again).equals(readFileSync(join(root, "green.tar")))).toBe(true);
});

test("diffs that touch anything but the approved files are refused and nothing is written", async () => {
  const other = diffOf(OTHER, FIXED[OTHER]);
  const second = (extra: string) => `${diffs.test}${extra}`;
  const refused: [string, string[]][] = [
    ["another file", [diffs.test, other]],
    ["the source in the test position", [diffs.implementation]],
    ["the test in the source position", [diffs.test, diffs.test]],
    ["two files in one diff", [second(other)]],
    ["a third diff", [diffs.test, diffs.implementation, diffs.test]],
    ["a rename", [diffs.test.replace(`+++ b/${TEST}`, "+++ b/tests/renamed.test.js")]],
    [
      "a new file",
      [
        diffs.test.replace(
          `diff --git a/${TEST} b/${TEST}\n`,
          `diff --git a/${TEST} b/${TEST}\nnew file mode 100644\n`,
        ),
      ],
    ],
    [
      "a mode change",
      [diffs.test.replace(`--- a/${TEST}`, `old mode 100644\nnew mode 100755\n--- a/${TEST}`)],
    ],
    ["binary text", [`diff --git a/${TEST} b/${TEST}\nGIT binary patch\nliteral 0\n`]],
    ["a path traversal", [diffs.test.replaceAll(TEST, "tests/../src/other.js")]],
    ["an empty diff", [""]],
    ["a hunk that does not apply", [diffs.test.replace("add(1, 1)", "add(9, 9)")]],
  ];
  for (const [label, list] of refused) {
    const destination = join(root, "refused.tar");
    const request: StepRequest = { ...step("green"), diffs: list, diffSha256: list.map(sha) };
    await expect(writer()(item, request, destination), label).rejects.toMatchObject({
      name: "LiveServicesError",
      code: expect.stringMatching(/^invalid_/),
    });
    expect(existsSync(destination), label).toBe(false);
    expect(scratchEntries(), label).toEqual([]);
  }
});

test("the writer binds the request to the case and its approved files", async () => {
  const destination = join(root, "out.tar");
  await expect(
    writer()(item, { ...step("red"), base: "3".repeat(40) }, destination),
  ).rejects.toMatchObject({ code: "invalid_input" });
  const unapproved = createSourceWriter({
    mirror: () => mirror,
    approved: () => ({ source: "src/../x.js", test: TEST }),
    tmpDir: scratch,
  });
  await expect(unapproved(item, step("red"), destination)).rejects.toMatchObject({
    code: "invalid_path",
  });
  const unknown = createSourceWriter({
    mirror: () => mirror,
    approved: () => undefined,
    tmpDir: scratch,
  });
  await expect(unknown(item, step("red"), destination)).rejects.toMatchObject({
    code: "invalid_path",
  });
  expect(existsSync(destination)).toBe(false);
  expect(scratchEntries()).toEqual([]);
});

test("temporary directories are removed when the mirror or Git fails", async () => {
  const empty = join(root, "empty.git");
  git(root, ["init", "--quiet", "--bare", empty]);
  const failing = createSourceWriter({
    mirror: () => empty,
    approved: () => CASE,
    tmpDir: scratch,
  });
  await expect(failing(item, step("green"), join(root, "x.tar"))).rejects.toMatchObject({
    code: "missing_commit",
  });
  // The archive itself fails (the destination directory does not exist): still cleaned up.
  await expect(
    writer()(item, step("green"), join(root, "no", "such", "dir.tar")),
  ).rejects.toThrow();
  expect(scratchEntries()).toEqual([]);
});

// ---------------------------------------------------------------------------------------------
// execute, through createStepExecutor and a fake docker client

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
    fs.rmSync(file(name), { force: true });
    process.exitCode = cfg.exitCode ?? 0;
  });
}
`;

function fakeDocker(config: Record<string, unknown> = {}): string {
  const dir = join(root, "fake");
  mkdirSync(join(dir, "containers"), { recursive: true });
  mkdirSync(join(root, "case"), { recursive: true });
  writeFileSync(join(root, "case", "repro.mjs"), "// repro");
  writeFileSync(join(dir, "docker.cjs"), FAKE);
  chmodSync(join(dir, "docker.cjs"), 0o755);
  writeFileSync(join(dir, "calls"), "");
  const defaults = { host: "unix:///fake.sock", image: `sha256:${"c".repeat(64)}` };
  writeFileSync(join(dir, "config.json"), JSON.stringify({ ...defaults, ...config }));
  return join(dir, "docker.cjs");
}

const context = (signal = new AbortController().signal) => ({
  signal,
  deadlineMs: Date.now() + 20_000,
});
const dockerRuns = () =>
  readFileSync(join(root, "fake", "calls"), "utf8")
    .split("\n")
    .filter(Boolean)
    .filter((line) => JSON.parse(line).args[0] === "run");

test("execute runs a step on the archive of bad plus its diffs, in the fake sandbox only", async () => {
  const docker = fakeDocker();
  const services = createLiveServices(options({ docker }));
  const request = step("green");
  const outcome = await services.execute(item, request, context());
  expect(outcome).toMatchObject({ status: "passed", diffSha256: request.diffSha256 });
  expect(dockerRuns()).toHaveLength(2);

  // What the sandbox received is the patched archive: the first tar of the build input.
  const received = join(root, "received.tar");
  writeFileSync(received, readFileSync(join(root, "fake", "received-build")));
  expect(file(received, SOURCE)).toBe(FIXED[SOURCE]);
  expect(file(received, TEST)).toBe(FIXED[TEST]);
  expect(file(received, OTHER)).toBe(FILES[OTHER]);

  // Both the sandbox state and the temporary repositories are gone.
  expect(scratchEntries()).toEqual([]);
  expect(readdirSync(join(root, "state", "tmp", "run-1"))).toEqual([]);
});

test("a red run counts as the bug only for the reviewed signature", async () => {
  const docker = fakeDocker({
    run: { exitCode: 1, stdout: "AssertionError: expected 2, received 0\n" },
  });
  const services = createLiveServices(options({ docker }));
  const outcome = await services.execute(item, step("red"), context());
  expect(outcome).toMatchObject({ status: "failed", kind: "expected" });
  expect(JSON.stringify(outcome)).not.toContain("AssertionError");
});

test("execute refuses diffs outside the approved files without starting a sandbox", async () => {
  const docker = fakeDocker();
  const services = createLiveServices(options({ docker }));
  const other = diffOf(OTHER, FIXED[OTHER]);
  const request: StepRequest = {
    ...step("green"),
    diffs: [diffs.test, other],
    diffSha256: [diffs.test, other].map(sha),
  };
  expect(await services.execute(item, request, context())).toEqual({
    status: "error",
    evidenceRefs: [],
  });
  expect(dockerRuns()).toEqual([]);
  expect(scratchEntries()).toEqual([]);
});

test("execute only runs the approved test of a configured case", async () => {
  const docker = fakeDocker();
  const services = createLiveServices(options({ docker }));
  const error = { status: "error", evidenceRefs: [] };
  expect(
    await services.execute(item, { ...step("red"), testPath: "tests/other.test.js" }, context()),
  ).toEqual(error);
  expect(await services.execute({ ...item, caseId: "case-2" }, step("red"), context())).toEqual(
    error,
  );
  expect(dockerRuns()).toEqual([]);
});

test("an aborted call starts nothing and leaves nothing behind", async () => {
  const docker = fakeDocker();
  const services = createLiveServices(options({ docker }));
  const controller = new AbortController();
  controller.abort();
  const outcome = await services.execute(item, step("green"), context(controller.signal));
  expect(outcome.status).toBe("cancelled");
  expect(dockerRuns()).toEqual([]);
  expect(scratchEntries()).toEqual([]);
});

// ---------------------------------------------------------------------------------------------
// scanner

const target: Target = {
  project: "target-proj",
  base: "1".repeat(40),
  candidate: "2".repeat(40),
  patchDigest: "3".repeat(64),
};
const approvedScanner = {
  approvedProjects: ["target-proj"],
  productProjects: ["kab-toota-product"],
};

test("without a scanner lookup finds nothing, submit is absent and poll never reports a scan", async () => {
  const services = createLiveServices(options());
  expect(services.id).toBe(LIVE_SERVICES_ID);
  expect(services.id).not.toMatch(/demo|fixture|sample|synthetic/i);
  expect(Object.hasOwn(services, "submit")).toBe(false);
  expect(services.submit).toBeUndefined();
  expect(await services.lookup(target, context())).toBeNull();
  const saved = { ...target, taskId: "task-1" };
  expect(await services.poll(target, saved, context())).toBeNull();
});

test("a scanner adapter is passed through its approval checks", async () => {
  const saved = { ...target, taskId: "task-1" };
  const adapter: TargetScanner = {
    lookup: vi.fn(async () => saved),
    submit: vi.fn(async () => saved),
  };
  const request = vi.fn(async (url: string) =>
    Response.json(
      url.includes("ce/task")
        ? {
            task: {
              id: "task-1",
              componentKey: "target-proj",
              type: "REPORT",
              status: "SUCCESS",
              analysisId: "analysis-1",
            },
          }
        : { projectStatus: { status: "OK" } },
    ),
  );
  const services = createLiveServices(
    options({
      scanner: {
        adapter,
        config: approvedScanner,
        selected: ["case-1"],
        token: "token",
        request: request as unknown as typeof fetch,
      },
    }),
  );
  expect(services.submit).toBeTypeOf("function");

  expect(await services.lookup(target, context())).toEqual(saved);
  expect(adapter.lookup).toHaveBeenCalledWith(target, submissionKey(target), expect.anything());

  const key = submissionKey(target);
  expect(await services.submit?.(target, key, context())).toEqual(saved);
  expect(adapter.submit).toHaveBeenCalledTimes(1);

  const result = await services.poll(target, saved, context());
  expect(result?.scan).toMatchObject({
    gate: "pass",
    analysisId: "analysis-1",
    project: "target-proj",
  });
  expect(request).toHaveBeenCalled();

  // Outside the approval, or for a product project, the adapter is never reached.
  const outside = { ...target, project: "elsewhere" };
  await expect(services.lookup(outside, context())).rejects.toMatchObject({
    name: "SubmissionDenied",
  });
  await expect(services.submit?.(outside, submissionKey(outside), context())).rejects.toMatchObject(
    {
      name: "SubmissionDenied",
    },
  );
  expect(adapter.lookup).toHaveBeenCalledTimes(1);
  expect(adapter.submit).toHaveBeenCalledTimes(1);
});

// ---------------------------------------------------------------------------------------------
// configuration

test("construction fails closed on unapproved paths, projects and scanner projects", () => {
  const adapter: TargetScanner = { lookup: vi.fn(async () => null), submit: vi.fn() };
  const bad = (cases: Record<string, LiveCase>) => () => createLiveServices(options({ cases }));
  expect(bad({})).toThrow(/at least one case/);
  expect(bad({ "case-1": { ...CASE, source: "src/../../x.js" } })).toThrow(/unapproved/);
  expect(bad({ "case-1": { ...CASE, test: "src/lib.js" } })).toThrow(/unapproved/);
  expect(bad({ "case-1": { ...CASE, project: "not a project" } })).toThrow(/unapproved/);
  expect(bad({ "case-1": { ...CASE, testCommand: [] } })).toThrow(/test command/);
  expect(() => createLiveServices(options({ diffs: undefined as never }))).toThrow();
  const scanner = {
    adapter,
    selected: ["case-1"],
    token: "token",
    config: { ...approvedScanner, approvedProjects: ["other-proj"] },
  };
  expect(() => createLiveServices(options({ scanner }))).toThrow(/approved scanner project/);
  const product = {
    ...scanner,
    config: { approvedProjects: ["target-proj"], productProjects: ["target-proj"] },
  };
  expect(() => createLiveServices(options({ scanner: product }))).toThrow();
});

// ---------------------------------------------------------------------------------------------
// selective scanning

const UNSCANNED = { ...CASE, project: "kab-toota-unscanned" };

function mixed(request?: typeof fetch) {
  const saved = { ...target, taskId: "task-1" };
  const adapter: TargetScanner = {
    lookup: vi.fn(async () => saved),
    submit: vi.fn(async () => saved),
  };
  const services = createLiveServices(
    options({
      cases: { "case-1": CASE, "case-2": UNSCANNED },
      scanner: {
        adapter,
        config: { ...approvedScanner, approvedProjects: [target.project, "other-proj"] },
        selected: ["case-1"],
        token: "token",
        request,
      },
    }),
  );
  return { adapter, saved, services };
}

test("a scanner requires an explicit, non-empty selection that matches the approved projects", () => {
  const adapter: TargetScanner = { lookup: vi.fn(async () => null), submit: vi.fn() };
  const make =
    (selected: string[], cases: Record<string, LiveCase> = { "case-1": CASE }) =>
    () =>
      createLiveServices(
        options({
          cases,
          scanner: { adapter, config: approvedScanner, selected, token: "token" },
        }),
      );
  expect(make([])).toThrow(/explicit selection/);
  expect(make(["case-9"])).toThrow(/explicit selection/);
  expect(make(["case-1", "case-1"])).toThrow(/explicit selection/);
  expect(make(undefined as never)).toThrow(/explicit selection/);
  // An unselected case cannot name the approved project, and a selected one must.
  expect(make(["case-1"], { "case-1": CASE, "case-2": CASE })).toThrow(/approved scanner project/);
  expect(make(["case-1"], { "case-1": UNSCANNED })).toThrow(/approved scanner project/);
  expect(make(["case-1"], { "case-1": CASE, "case-2": UNSCANNED })).not.toThrow();
});

test("an unselected case never reaches the scanner for lookup, submit or poll", async () => {
  const request = vi.fn(async () => Response.json({}));
  const { adapter, saved, services } = mixed(request as unknown as typeof fetch);
  const other = { ...target, project: "kab-toota-unscanned" };
  const receipt = { ...other, taskId: "task-1" };

  expect(await services.lookup(other, context())).toBeNull();
  await expect(services.submit?.(other, submissionKey(other), context())).rejects.toMatchObject({
    name: "SubmissionDenied",
  });
  expect(await services.poll(other, receipt, context())).toBeNull();
  // An extra approved project with no selected case is not a scanner route either.
  await expect(
    services.lookup({ ...target, project: "other-proj" }, context()),
  ).rejects.toMatchObject({
    name: "SubmissionDenied",
  });
  expect(adapter.lookup).not.toHaveBeenCalled();
  expect(adapter.submit).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();

  // The selected project still reaches it, with the durable receipt unchanged.
  expect(await services.lookup(target, context())).toEqual(saved);
  expect(adapter.lookup).toHaveBeenCalledTimes(1);
});

test("a receipt for other bytes than the selected target is a conflict, never absence", async () => {
  const { adapter, services } = mixed();
  vi.mocked(adapter.lookup).mockResolvedValue({
    ...target,
    patchDigest: "4".repeat(64),
    taskId: "task-1",
  });
  await expect(services.lookup(target, context())).rejects.toMatchObject({
    name: "ReceiptMismatch",
  });
  // A stale receipt handed to poll is refused before any request.
  const request = vi.fn(async () => Response.json({}));
  const polled = createLiveServices(
    options({
      cases: { "case-1": CASE },
      scanner: {
        adapter,
        config: approvedScanner,
        selected: ["case-1"],
        token: "token",
        request: request as unknown as typeof fetch,
      },
    }),
  );
  expect(
    await polled.poll(
      target,
      { ...target, candidate: "9".repeat(40), taskId: "task-1" },
      context(),
    ),
  ).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
