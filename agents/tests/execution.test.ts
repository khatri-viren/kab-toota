// Docker-free: a fake `docker` client records what it was asked to do. No target command runs.

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { JobContext, RegressionCase } from "../../contracts/index.js";
import { createEvidenceStore } from "../src/execution/evidence.js";
import {
  createDockerExecutor,
  DEFAULT_IMAGES,
  type DockerExecutorOptions,
} from "../src/execution/executor.js";
import { OutputCapture } from "../src/execution/output.js";
import type { ExecutionEvidence } from "../src/execution/types.js";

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
else if (args[0] === "image") config.missing ? fail("No such image", 1) : console.log(config.image);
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
  const nonce = args[args.indexOf("-c") + 3];
  const labels = args.filter((_, index) => args[index - 1] === "--label");
  fs.writeFileSync(file(name), labels.join("\\n"));
  let received = 0;
  process.stdin.on("data", (chunk) => { received += chunk.length; });
  process.stdin.on("end", () => {
    fs.writeFileSync(join(__dirname, "received"), String(received));
    process.stderr.write(config.stderr ?? "");
    if (!config.unready) process.stderr.write(nonce + " ready\\n");
    if (config.unsaved) process.stderr.write("\\n" + nonce + " unsaved\\n");
    for (let i = 0; i < (config.repeat ?? 1); i++) process.stdout.write(config.stdout ?? "");
    const finish = (code) => {
      if (!config.leave) fs.rmSync(file(name), { force: true });
      process.exitCode = code;
    };
    if (!config.hang) return finish(config.exitCode ?? 0);
    const timer = setInterval(() => {
      if (fs.existsSync(file(name))) return;
      clearInterval(timer);
      finish(137);
    }, 10);
  });
}
`;

const commit = "a".repeat(40);
const manifest: RegressionCase = {
  schemaVersion: 1,
  caseId: "case-1",
  repository: "fixture:none",
  good: "1".repeat(40),
  bad: "2".repeat(40),
  runtime: "node@24.8.0",
  build: ["npm", "run", "build"],
  repro: ["node", "/case/repro.mjs", "$(touch /pwned); `id` \"'"],
  suite: ["npm", "test"],
  failureSignature: "boom",
  timeoutMs: 20_000,
};
const image = `sha256:${"c".repeat(64)}`;
const emptyTar = Buffer.alloc(1024);

let root: string;
let stateDir: string;
let caseDir: string;

function configure(config: Record<string, unknown> = {}): void {
  const defaults = { host: "unix:///fake.sock", image };
  writeFileSync(join(root, "fake/config.json"), JSON.stringify({ ...defaults, ...config }));
}

function create(options: Partial<DockerExecutorOptions> = {}) {
  return createDockerExecutor({
    stateDir,
    source: async (_manifest, _commit, destination) => writeFileSync(destination, emptyTar),
    caseFiles: () => caseDir,
    docker: join(root, "fake/docker.cjs"),
    ...options,
  });
}

function context(options: Partial<JobContext> = {}): JobContext {
  return {
    runId: "run-1",
    caseId: manifest.caseId,
    deadlineMs: Date.now() + 20_000,
    signal: new AbortController().signal,
    progress: () => {},
    ...options,
  };
}

const job = (operation: "build" | "repro" | "suite") => ({ manifest, operation, commit });

function calls(kind: string): { args: string[]; env: Record<string, string> }[] {
  return readFileSync(join(root, "fake/calls"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter(({ args }) => args[0] === kind);
}

const containers = () => readdirSync(join(root, "fake/containers"));
const archives = () =>
  readdirSync(join(stateDir, "builds"), { recursive: true }).filter((f) => `${f}`.endsWith(".tar"));

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "kab-execution-")));
  stateDir = join(root, "state");
  caseDir = join(root, "case");
  mkdirSync(join(root, "fake/containers"), { recursive: true });
  mkdirSync(join(caseDir, "lib"), { recursive: true });
  writeFileSync(join(caseDir, "repro.mjs"), "// repro");
  writeFileSync(join(caseDir, "lib/data.txt"), "data");
  writeFileSync(join(root, "fake/docker.cjs"), FAKE);
  chmodSync(join(root, "fake/docker.cjs"), 0o755);
  configure();
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

test("runs jobs with exactly the expected container restrictions", async () => {
  vi.stubEnv("SECRET_TOKEN", "do-not-leak");
  const executor = await create();
  configure({ stdout: "archive" });
  await executor.execute(job("build"), context());
  configure({ stdout: "hello" });
  const result = await executor.execute(job("repro"), context());
  expect(result).toMatchObject({
    ...{ exitCode: 0, signal: null, timedOut: false, cancelled: false },
  });
  const record = await executor.evidence.get(result.evidenceRefs[0]);
  expect(record).toMatchObject({ output: "hello", command: manifest.repro, operation: "repro" });
  expect(record.environment).toBe(await executor.environment(manifest));

  const [build, repro] = calls("run");
  const { args } = repro;
  const name = args[args.indexOf("--name") + 1];
  const script = args[args.indexOf("-c") + 1];
  const nonce = args[args.indexOf("-c") + 3];
  const [snapshot] = readdirSync(join(stateDir, "cases"));
  const tmpfs = "rw,exec,nosuid,nodev";
  const MiB = 1024 * 1024;
  expect(name).toMatch(/^kab-toota-[a-f0-9]{24}$/);
  expect(args).toEqual([
    ...["run", "--rm", "-i", "--init", "--pull=never", "--name", name],
    ...["--label", "kab-toota.run=run-1", "--label", "kab-toota.case=case-1"],
    ...["--network", "none", "--read-only", "--cap-drop", "ALL"],
    ...["--security-opt", "no-new-privileges", "--user", "1000:1000"],
    ...["--cpus", "2", "--pids-limit", "256"],
    ...["--memory", `${1024 * MiB}`, "--memory-swap", `${1024 * MiB}`, "--log-driver", "none"],
    ...["--tmpfs", `/work:${tmpfs},size=${1024 * MiB},uid=1000,gid=1000,mode=0700`],
    ...["--tmpfs", `/tmp:${tmpfs},size=${128 * MiB},uid=1000,gid=1000,mode=0700`],
    ...["--mount", `type=bind,src=${join(stateDir, "cases", snapshot)},dst=/case,readonly`],
    ...["--env", "HOME=/tmp", "--env", "CI=1", "--env", "NO_COLOR=1", "--env", "FORCE_COLOR=0"],
    ...["--workdir", "/work", "--entrypoint", "/bin/sh", image],
    ...["-c", script, "sh", nonce, "repro", "0", ...manifest.repro],
  ]);
  // One fixed script for every job: target text only ever appears as later arguments.
  expect(build.args[build.args.indexOf("-c") + 1]).toBe(script);
  expect(script).not.toContain("/case/repro.mjs");
  // macOS adds its own variable to every process.
  const names = Object.keys(repro.env).filter((key) => key !== "__CF_USER_TEXT_ENCODING");
  expect(names.sort()).toEqual(["DOCKER_CONFIG", "DOCKER_HOST", "HOME", "PATH"]);
  expect(readdirSync(repro.env.DOCKER_CONFIG)).toEqual([]);
  expect(readFileSync(join(root, "fake/calls"), "utf8")).not.toContain("do-not-leak");
  expect(containers()).toEqual([]);
});

test("starts nothing for an expired deadline or an aborted signal", async () => {
  const executor = await create();
  const late = await executor.execute(job("repro"), context({ deadlineMs: Date.now() - 1 }));
  expect(late).toMatchObject({ exitCode: null, timedOut: true, cancelled: false });
  const signal = AbortSignal.abort();
  const aborted = await executor.execute(job("repro"), context({ signal, deadlineMs: 0 }));
  expect(aborted).toMatchObject({ exitCode: null, timedOut: false, cancelled: true });
  expect((await executor.evidence.get(aborted.evidenceRefs[0])).cancelled).toBe(true);
  expect(calls("run")).toEqual([]);
});

test("removes the container when a job times out or is cancelled", async () => {
  const executor = await create();
  await executor.execute(job("build"), context());
  configure({ hang: true, stdout: "partial" });
  const ended = { exitCode: null, signal: "SIGKILL" };

  const late = await executor.execute(job("repro"), context({ deadlineMs: Date.now() + 700 }));
  expect(late).toMatchObject({ ...ended, timedOut: true, cancelled: false });
  expect((await executor.evidence.get(late.evidenceRefs[0])).output).toBe("partial");
  expect(containers()).toEqual([]);

  const quick = { ...manifest, timeoutMs: 700 };
  configure();
  await executor.execute({ ...job("build"), manifest: quick }, context());
  configure({ hang: true });
  const limited = await executor.execute({ ...job("repro"), manifest: quick }, context());
  expect(limited).toMatchObject({ ...ended, timedOut: true, cancelled: false });

  const controller = new AbortController();
  setTimeout(() => controller.abort(), 500);
  const { signal } = controller;
  const cancelled = await executor.execute(job("suite"), context({ signal }));
  expect(cancelled).toMatchObject({ ...ended, timedOut: false, cancelled: true });
  expect(containers()).toEqual([]);
});

test("only a successful build leaves an archive, and never a stale one", async () => {
  const executor = await create();
  const build = () => executor.execute(job("build"), context());
  const missing = { code: "build_required" };
  await expect(executor.execute(job("repro"), context())).rejects.toMatchObject(missing);

  const good = async () => {
    configure({ stdout: "archive" });
    expect((await build()).exitCode).toBe(0);
    expect(archives()).toHaveLength(1);
  };
  await good();
  expect(statSync(join(stateDir, "builds", `${archives()[0]}`)).mode & 0o777).toBe(0o600);

  configure({ stdout: "archive", exitCode: 3 });
  expect((await build()).exitCode).toBe(3);
  expect(archives()).toEqual([]);
  await expect(executor.execute(job("suite"), context())).rejects.toMatchObject(missing);

  await good();
  configure({ stdout: "archive", hang: true });
  const late = await executor.execute(job("build"), context({ deadlineMs: Date.now() + 500 }));
  expect(late.timedOut).toBe(true);
  expect(archives()).toEqual([]);

  await good();
  await executor.execute(job("build"), context({ signal: AbortSignal.abort() }));
  expect(archives()).toEqual([]);

  await good();
  configure({ exitCode: 125 });
  await expect(build()).rejects.toMatchObject({ code: "unavailable" });
  expect(archives()).toEqual([]);
  expect(readdirSync(join(stateDir, "tmp/run-1"))).toEqual([]);
});

test("discards build output in every environment but keeps evidence", async () => {
  const executor = await create();
  await executor.discard(manifest, commit);
  const { evidenceRefs } = await executor.execute(job("build"), context());
  await executor.execute({ ...job("build"), manifest: { ...manifest, timeoutMs: 1e4 } }, context());
  await executor.execute({ ...job("build"), commit: "b".repeat(40) }, context());
  expect(archives()).toHaveLength(3);

  await executor.discard(manifest, commit);
  expect(archives()).toHaveLength(1);
  await expect(executor.execute(job("repro"), context())).rejects.toMatchObject({
    code: "build_required",
  });
  expect((await executor.evidence.get(evidenceRefs[0])).commit).toBe(commit);
  await executor.discard(manifest, commit);
  await expect(executor.discard(manifest, "../..")).rejects.toMatchObject({
    code: "invalid_input",
  });
});

test("maps infrastructure failures to errors and target failures to results", async () => {
  const executor = await create({ limits: { archiveBytes: 4096 } });
  await executor.execute(job("build"), context());
  const repro = () => executor.execute(job("repro"), context());

  configure({ unready: true, exitCode: 1, stderr: "tar: no space left" });
  await expect(repro()).rejects.toMatchObject({
    code: "setup_failed",
    message: expect.stringContaining("no space left"),
  });
  configure({ unready: true, exitCode: 0 });
  await expect(repro()).rejects.toMatchObject({ code: "setup_failed" });
  configure({ unready: true, exitCode: 125, stderr: "daemon error", leave: true });
  await expect(repro()).rejects.toMatchObject({ code: "unavailable", retryable: true });
  expect(containers()).toEqual([]);
  // Refused even after target code started.
  configure({ exitCode: 125 });
  await expect(repro()).rejects.toMatchObject({ code: "unavailable" });

  for (const exitCode of [1, 126, 127, 137]) {
    configure({ exitCode, stdout: "deadbeef ready\n" });
    expect(await repro()).toMatchObject({ exitCode, timedOut: false, cancelled: false });
  }

  const build = () => executor.execute(job("build"), context());
  configure({ unsaved: true, exitCode: 125 });
  await expect(build()).rejects.toMatchObject({ code: "setup_failed" });
  configure({ stdout: "x".repeat(1024), repeat: 100 });
  await expect(build()).rejects.toMatchObject({ code: "setup_failed" });
  expect(archives()).toEqual([]);
  expect(containers()).toEqual([]);
});

test("fails closed without a usable Docker or runtime", async () => {
  const unavailable = { code: "unavailable" };
  await expect(create({ docker: join(root, "absent") })).rejects.toMatchObject(unavailable);
  configure({ down: true });
  await expect(create()).rejects.toMatchObject(unavailable);
  configure({ host: "tcp://192.0.2.1:2375" });
  await expect(create()).rejects.toMatchObject(unavailable);

  configure({ missing: true });
  const unsupported = { code: "unsupported_runtime" };
  const executor = await create();
  await expect(executor.environment(manifest)).rejects.toMatchObject(unsupported);
  configure();
  for (const runtime of ["node@1.0.0", "constructor"]) {
    await expect(executor.environment({ ...manifest, runtime })).rejects.toMatchObject(unsupported);
  }
  const unpinned = await create({ images: { "node@24.8.0": "node:24.8.0-alpine" } });
  await expect(unpinned.environment(manifest)).rejects.toMatchObject(unsupported);
  expect(DEFAULT_IMAGES["node@24.8.0"]).toMatch(/^node@sha256:[a-f0-9]{64}$/);
});

test("refuses source archives it cannot reproduce faithfully", async () => {
  const header = Buffer.alloc(512);
  header.write("long", 0);
  header.write("00000000000\0", 124);
  const pax = Buffer.concat([header, emptyTar]);
  pax[156] = "x".charCodeAt(0);
  for (const tar of [pax, Buffer.concat([header]), Buffer.alloc(0)]) {
    const executor = await create({ source: async (_m, _c, path) => writeFileSync(path, tar) });
    await expect(executor.execute(job("build"), context())).rejects.toMatchObject({
      code: "setup_failed",
    });
  }
  const broken = await create({ source: () => Promise.reject(new Error("no commit")) });
  await expect(broken.execute(job("build"), context())).rejects.toMatchObject({
    code: "unavailable",
    cause: new Error("no commit"),
  });
  expect(calls("run")).toEqual([]);
});

test("snapshots case files and refuses unsafe or altered ones", async () => {
  const executor = await create();
  const before = await executor.environment(manifest);
  await executor.execute(job("build"), context());
  const [name] = readdirSync(join(stateDir, "cases"));
  const saved = join(stateDir, "cases", name, "repro.mjs");

  // A running case keeps the approved copy; a new executor sees a different environment.
  writeFileSync(join(caseDir, "repro.mjs"), "// edited");
  expect(await executor.environment(manifest)).toBe(before);
  expect(readFileSync(saved, "utf8")).toBe("// repro");
  expect(await (await create()).environment(manifest)).not.toBe(before);

  chmodSync(saved, 0o600);
  writeFileSync(saved, "// tampered");
  const invalid = { code: "invalid_input" };
  await expect(executor.execute(job("repro"), context())).rejects.toMatchObject(invalid);

  symlinkSync("/etc/hosts", join(caseDir, "link"));
  await expect((await create()).environment(manifest)).rejects.toMatchObject(invalid);
  const absent = await create({ caseFiles: () => join(root, "absent") });
  await expect(absent.environment(manifest)).rejects.toMatchObject(invalid);
  expect(readdirSync(join(stateDir, "cases")).filter((f) => f.endsWith(".tmp"))).toEqual([]);
});

test("environment is stable across executors and sensitive to every input", async () => {
  const environment = async (
    change: Partial<RegressionCase> = {},
    options: Partial<DockerExecutorOptions> = {},
  ) => (await create(options)).environment({ ...manifest, ...change });
  const base = await environment();
  expect(base).toMatch(/^[a-f0-9]{64}$/);
  expect(await environment({}, { stateDir: join(root, "other") })).toBe(base);
  // These identify the case, not the conditions it runs under.
  expect(await environment({ caseId: "other", failureSignature: "other" })).toBe(base);

  const changed = [
    await environment({ build: ["npm", "run build"] }),
    await environment({ repro: ["node"] }),
    await environment({ suite: ["node"] }),
    await environment({ timeoutMs: 1 }),
    await environment({}, { limits: { pids: 7 } }),
    await environment({}, { caseFiles: undefined }),
  ];
  configure({ image: `sha256:${"d".repeat(64)}` });
  changed.push(await environment());
  expect(new Set([base, ...changed]).size).toBe(changed.length + 1);
});

test("keeps the head and tail of output in fixed memory", async () => {
  const text = Array.from({ length: 50 }, (_, index) => `${index},`).join("");
  for (const size of [1, 3, 7, 64, text.length]) {
    const capture = new OutputCapture(21);
    for (let at = 0; at < text.length; at += size) {
      capture.write(Buffer.from(text.slice(at, at + size)));
    }
    expect(capture.truncated).toBe(true);
    const omitted = text.length - 21;
    const marker = `\n[... ${omitted} bytes omitted ...]\n`;
    expect(capture.text()).toBe(text.slice(0, 11) + marker + text.slice(-10));
  }
  const exact = new OutputCapture(6);
  exact.write(Buffer.from("ab"));
  exact.write(Buffer.from("cdef"));
  expect([exact.text(), exact.truncated]).toEqual(["abcdef", false]);

  const executor = await create({ limits: { outputBytes: 1000 } });
  await executor.execute(job("build"), context());
  configure({ stdout: "y".repeat(65_536), repeat: 320 });
  const { evidenceRefs } = await executor.execute(job("repro"), context());
  const record = await executor.evidence.get(evidenceRefs[0]);
  expect(record.outputTruncated).toBe(true);
  expect(record.output.length).toBeLessThan(1100);
});

test("evidence is content-addressed, private and checked on read", async () => {
  const dir = join(root, "evidence");
  const store = await createEvidenceStore(dir);
  const evidence: ExecutionEvidence = {
    schemaVersion: 1,
    caseId: "case-1",
    commit,
    operation: "repro",
    command: ["node"],
    environment: "e".repeat(64),
    exitCode: 1,
    signal: null,
    timedOut: false,
    cancelled: false,
    durationMs: 5,
    output: "boom",
    outputTruncated: false,
  };
  const ref = await store.put(evidence);
  expect(await store.put(evidence)).toBe(ref);
  expect(await store.get(ref)).toEqual(evidence);
  expect(readdirSync(dir)).toEqual([ref]);
  expect(statSync(dir).mode & 0o777).toBe(0o700);
  expect(statSync(join(dir, ref)).mode & 0o777).toBe(0o600);

  writeFileSync(join(dir, ref), JSON.stringify({ ...evidence, exitCode: 0 }));
  await expect(store.get(ref)).rejects.toThrow("does not match");
  writeFileSync(join(root, "outside"), "{}");
  for (const bad of ["../outside", "", `${ref}/`, ref.toUpperCase(), "f".repeat(64)]) {
    await expect(store.get(bad)).rejects.toThrow();
  }
  await expect(store.put({ ...evidence, commit: "main" })).rejects.toThrow();
});

test("prefetches dependencies only on request, with network but no case files", async () => {
  const executor = await create();
  const before = await executor.environment(manifest);
  await expect(executor.prefetchDependencies(manifest, context())).rejects.toMatchObject({
    code: "invalid_input",
  });
  const input = { packageJson: "{}", packageLock: '{"lockfileVersion":3}' };
  configure({ exitCode: 1 });
  await expect(executor.prefetchDependencies(manifest, context(), input)).rejects.toMatchObject({
    code: "setup_failed",
  });
  expect(await executor.environment(manifest)).toBe(before);

  configure({ stdout: "modules" });
  const first = await executor.prefetchDependencies(manifest, context(), input);
  expect(first.cached).toBe(false);
  const { args } = calls("run")[1];
  expect(args[args.indexOf("--network") + 1]).toBe("bridge");
  expect(args.filter((arg) => arg.startsWith("type=bind"))).toEqual([
    expect.stringMatching(/\/tmp\/run-1\/[a-f0-9]+\/input,dst=\/input,readonly$/),
  ]);
  expect(args).toEqual(expect.arrayContaining(["--read-only", "--cap-drop", "1000:1000"]));
  expect(await executor.prefetchDependencies(manifest, context(), input)).toEqual({
    ...first,
    cached: true,
  });
  expect(await executor.environment(manifest)).not.toBe(before);

  // The build receives the source padded to a block, then the dependencies, and stays offline.
  await executor.execute(job("build"), context());
  const build = calls("run")[2].args;
  expect(build[build.indexOf("--network") + 1]).toBe("none");
  expect(build.slice(build.indexOf("-c") + 4, build.indexOf("-c") + 6)).toEqual(["build", "1"]);
  expect(readFileSync(join(root, "fake/received"), "utf8")).toBe(`${65_536 * 2}`);
});

test("reaps only the containers and temporary files of the given run", async () => {
  const executor = await create();
  for (const run of ["run-1", "run-10"]) {
    writeFileSync(join(root, "fake/containers", run), `kab-toota.run=${run}`);
    mkdirSync(join(stateDir, "tmp", run, "left"), { recursive: true });
  }
  expect(await executor.reapOrphans("run-1")).toBe(1);
  expect(await executor.reapOrphans("run-1")).toBe(0);
  expect(containers()).toEqual(["run-10"]);
  expect(existsSync(join(stateDir, "tmp/run-1"))).toBe(false);
  expect(existsSync(join(stateDir, "tmp/run-10/left"))).toBe(true);
  await expect(executor.reapOrphans("../evidence")).rejects.toMatchObject({
    code: "invalid_input",
  });
});
