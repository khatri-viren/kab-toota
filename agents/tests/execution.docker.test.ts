// Real isolation checks. Run with KAB_DOCKER=1; KAB_NETWORK=1 also runs the download test.

import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { JobContext, RegressionCase } from "../../contracts/index.js";
import { createDockerExecutor, type DockerExecutor } from "../src/execution/executor.js";
import { createStepRunner } from "../src/execution/steps.js";

const MiB = 1024 * 1024;
const runId = `test-${randomBytes(6).toString("hex")}`;
const commit = "a".repeat(40);
const limits = { memoryBytes: 256 * MiB, pids: 64, workBytes: 32 * MiB, tmpBytes: 16 * MiB };
const longName = `${"deep-directory/".repeat(8)}file.txt`;

const caseScripts: Record<string, string> = {
  "probe.mjs": `
    import fs from "node:fs";
    import net from "node:net";
    import { lookup } from "node:dns/promises";
    const attempt = (action) => { try { action(); return "ALLOWED"; } catch (e) { return e.code; } };
    const connect = (host) => new Promise((done) => {
      const socket = net.connect({ host, port: 443, timeout: 3000 });
      socket.on("connect", () => done("ALLOWED"));
      socket.on("timeout", () => done("TIMEOUT"));
      socket.on("error", (e) => done(e.code));
    });
    const status = fs.readFileSync("/proc/self/status", "utf8");
    console.log(JSON.stringify({
      canary: attempt(() => console.log(fs.readFileSync(process.argv[2], "utf8"))),
      network: await connect("1.1.1.1"),
      dns: await lookup("example.com").then(() => "ALLOWED", () => "DENIED"),
      interfaces: fs.readdirSync("/sys/class/net").filter((name) => name.startsWith("eth")),
      root: attempt(() => fs.writeFileSync("/escape", "x")),
      usr: attempt(() => fs.writeFileSync("/usr/local/bin/node2", "x")),
      case: attempt(() => fs.writeFileSync("/case/new", "x")),
      edit: attempt(() => fs.appendFileSync("/case/probe.mjs", "x")),
      socket: fs.existsSync("/var/run/docker.sock"),
      uid: process.getuid(),
      gid: process.getgid(),
      capabilities: /CapEff:\\s*(\\w+)/.exec(status)[1],
      noNewPrivileges: /NoNewPrivs:\\s*(\\d)/.exec(status)[1],
      env: Object.keys(process.env).sort(),
    }));`,
  "hang.mjs": `
    import { spawn } from "node:child_process";
    process.on("SIGTERM", () => {});
    const child = "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)";
    for (let i = 0; i < 3; i++) {
      spawn(process.execPath, ["-e", child], { detached: true, stdio: "ignore" }).unref();
    }
    console.log("hanging");
    setInterval(() => {}, 1000);`,
  "memory.mjs": `
    const kept = [];
    for (let i = 0; i < 64; i++) kept.push(Buffer.alloc(32 * 1024 * 1024, 1));
    console.log("ESCAPED");`,
  "forks.mjs": `
    import { spawn } from "node:child_process";
    let running = 0;
    for (let i = 0; i < 300; i++) {
      const child = spawn("sleep", ["60"], { stdio: "ignore" });
      child.on("error", () => {});
      if (child.pid) running++;
    }
    console.log("running=" + running);
    process.exit(0);`,
  "disk.mjs": `
    import fs from "node:fs";
    for (const dir of ["/work", "/tmp"]) {
      let written = 0;
      try {
        for (; written < 100; written++) {
          fs.writeFileSync(dir + "/fill" + written, Buffer.alloc(1024 * 1024));
        }
      } catch (e) { console.log(dir, e.code, written <= 32); }
      for (let i = 0; i <= written; i++) fs.rmSync(dir + "/fill" + i, { force: true });
    }`,
  "state.mjs": `
    import fs from "node:fs";
    console.log(fs.readdirSync("/work").sort().join());
    console.log(fs.readFileSync("/work/built.txt", "utf8"));
    console.log(fs.readFileSync("/work/${longName}", "utf8"), fs.readFileSync("/work/link", "utf8"));
    console.log(JSON.stringify(process.argv.slice(2)));
    fs.writeFileSync("/work/left-behind", "x");
    fs.writeFileSync("/work/built.txt", "changed");`,
};

const base: RegressionCase = {
  schemaVersion: 1,
  caseId: "docker-case",
  repository: "fixture:none",
  good: "1".repeat(40),
  bad: "2".repeat(40),
  runtime: "node@24.8.0",
  build: ["true"],
  repro: ["true"],
  suite: ["true"],
  failureSignature: "boom",
  timeoutMs: 60_000,
};

function tarOf(files: Record<string, string | Buffer>): Buffer {
  const blocks: Buffer[] = [];
  for (const [path, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const split = path.length > 100 ? path.lastIndexOf("/", 155) : -1;
    const header = Buffer.alloc(512);
    header.write(path.slice(split + 1), 0);
    header.write("0000644\0" + "0000000\0" + "0000000\0", 100);
    header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
    header.write(`${"0".repeat(11)}\0        0`, 136);
    header.write("ustar\x0000", 257);
    if (split > 0) header.write(path.slice(0, split), 345);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

function containersOf(run: string): string[] {
  const args = ["ps", "-a", "-q", "--filter", `label=kab-toota.run=${run}`];
  return execFileSync("docker", args, { encoding: "utf8" }).split("\n").filter(Boolean);
}

describe.skipIf(process.env.KAB_DOCKER !== "1")("Docker isolation", { timeout: 120_000 }, () => {
  let root: string;
  let executor: DockerExecutor;
  let source: Buffer;

  const context = (options: Partial<JobContext> = {}): JobContext => ({
    ...{ runId, caseId: base.caseId, deadlineMs: Date.now() + 100_000 },
    ...{ signal: new AbortController().signal, progress: () => {} },
    ...options,
  });

  const execute = async (
    operation: "build" | "repro",
    manifest: RegressionCase,
    options?: Partial<JobContext>,
  ) => {
    const result = await executor.execute({ manifest, operation, commit }, context(options));
    const { output } = await executor.evidence.get(result.evidenceRefs[0]);
    return { ...result, output };
  };

  /** Builds a trivial tree for the command, then runs the command as its repro. */
  const repro = async (command: string[], options?: Partial<JobContext>) => {
    const manifest = { ...base, repro: command };
    expect((await execute("build", manifest)).exitCode).toBe(0);
    return execute("repro", manifest, options);
  };

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "kab-docker-")));
    mkdirSync(join(root, "case"));
    for (const [name, text] of Object.entries(caseScripts)) {
      writeFileSync(join(root, "case", name), text);
    }
    source = tarOf({ "index.js": "// target", [longName]: "deep" });
    executor = await createDockerExecutor({
      stateDir: join(root, "state"),
      source: async (_manifest, _commit, destination) => writeFileSync(destination, source),
      caseFiles: () => join(root, "case"),
      limits,
    });
  });

  afterAll(async () => {
    await executor?.reapOrphans(runId);
    if (root) rmSync(root, { recursive: true, force: true });
  });

  test("host files, network, devices and read-only paths are out of reach", async () => {
    const secret = `canary-${randomBytes(8).toString("hex")}`;
    writeFileSync(join(root, "canary.txt"), secret);
    const result = await repro(["node", "/case/probe.mjs", join(root, "canary.txt")]);
    expect(result.exitCode, result.output).toBe(0);
    expect(result.output).not.toContain(secret);
    const seen = JSON.parse(result.output);
    expect(seen).toMatchObject({
      ...{ canary: "ENOENT", dns: "DENIED", interfaces: [] },
      ...{ root: "EROFS", usr: "EROFS", case: "EROFS", edit: "EROFS" },
      ...{ socket: false, uid: 1000, gid: 1000 },
      ...{ capabilities: "0000000000000000", noNewPrivileges: "1" },
    });
    expect(seen.network).toMatch(/^E(NETUNREACH|HOSTUNREACH|ADDRNOTAVAIL)$/);
    const image = ["HOSTNAME", "NODE_VERSION", "PATH", "PWD", "SHLVL", "YARN_VERSION"];
    const allowed = [...image, "HOME", "CI", "NO_COLOR", "FORCE_COLOR"];
    expect(seen.env.filter((name: string) => !allowed.includes(name))).toEqual([]);
    expect(containersOf(runId)).toEqual([]);
  });

  test("a hanging process tree that ignores SIGTERM is gone after a timeout", async () => {
    const manifest = { ...base, repro: ["node", "/case/hang.mjs"], timeoutMs: 8000 };
    await execute("build", manifest);
    const result = await execute("repro", manifest);
    expect(result).toMatchObject({ exitCode: null, timedOut: true, cancelled: false });
    expect(result.output).toContain("hanging");
    expect(result.durationMs).toBeLessThan(30_000);
    expect(containersOf(runId)).toEqual([]);
  });

  test("cancelling stops a running job", async () => {
    const controller = new AbortController();
    const manifest = { ...base, repro: ["node", "/case/hang.mjs"] };
    await execute("build", manifest);
    setTimeout(() => controller.abort(), 3000);
    const result = await execute("repro", manifest, { signal: controller.signal });
    expect(result).toMatchObject({ exitCode: null, timedOut: false, cancelled: true });
    expect(containersOf(runId)).toEqual([]);
  });

  test("memory, process and disk use are contained", async () => {
    const memory = await repro(["node", "/case/memory.mjs"]);
    expect(memory.exitCode).not.toBe(0);
    expect(memory.output).not.toContain("ESCAPED");

    const forks = await repro(["node", "/case/forks.mjs"]);
    const running = /running=(\d+)/.exec(forks.output);
    if (running) expect(Number(running[1])).toBeLessThan(limits.pids);
    else expect(forks.exitCode).not.toBe(0);

    const disk = await repro(["node", "/case/disk.mjs"]);
    expect(disk.output.trim().split("\n")).toEqual(["/work ENOSPC true", "/tmp ENOSPC true"]);
    expect(containersOf(runId)).toEqual([]);
  });

  test("jobs see the build output but never each other's writes", async () => {
    const odd = ["$(id)", "a b", "`id`;", "'\"", "*"];
    const manifest = {
      ...base,
      build: ["sh", "-c", `echo building; printf ok > built.txt; ln -s ./${longName} link`],
      repro: ["node", "/case/state.mjs", ...odd],
    };
    const build = await execute("build", manifest);
    expect(build).toMatchObject({ exitCode: 0, output: "building\n" });
    const first = await execute("repro", manifest);
    expect(first.output.trim().split("\n")).toEqual([
      "built.txt,deep-directory,index.js,link",
      "ok",
      "deep deep",
      JSON.stringify(odd),
    ]);
    expect((await execute("repro", manifest)).output).toBe(first.output);

    await executor.discard(manifest, commit);
    await expect(execute("repro", manifest)).rejects.toMatchObject({ code: "build_required" });
  });

  test("target exits are results, setup failures are errors", async () => {
    expect(await repro(["sh", "-c", "echo out; echo err >&2; exit 7"])).toMatchObject({
      exitCode: 7,
      output: "out\nerr\n",
    });
    expect((await repro(["no-such-command"])).exitCode).toBe(127);
    expect((await execute("build", { ...base, build: ["false"] })).exitCode).toBe(1);

    const small = source;
    source = tarOf({ big: Buffer.alloc(limits.workBytes + MiB) });
    try {
      await expect(execute("build", base)).rejects.toMatchObject({ code: "setup_failed" });
    } finally {
      source = small;
    }
    expect(containersOf(runId)).toEqual([]);
  });

  test("containers of a killed controller can be reaped", async () => {
    const orphanRun = `${runId}-orphan`;
    const script = join(root, "controller.mjs");
    const module = new URL("../src/execution/executor.ts", import.meta.url).href;
    const job = { manifest: { ...base, build: ["sleep", "90"] }, operation: "build", commit };
    // Node can run the TypeScript sources once `.js` imports are mapped to them.
    writeFileSync(
      script,
      `import { registerHooks } from "node:module";
      import { writeFileSync } from "node:fs";
      registerHooks({ resolve(name, context, next) {
        try { return next(name, context); } catch (error) {
          if (!name.endsWith(".js")) throw error;
          return next(name.slice(0, -3) + ".ts", context);
        }
      } });
      const { createDockerExecutor } = await import(${JSON.stringify(module)});
      const executor = await createDockerExecutor({
        stateDir: ${JSON.stringify(join(root, "orphan-state"))},
        source: async (m, c, path) => writeFileSync(path, Buffer.alloc(1024)),
        limits: ${JSON.stringify(limits)},
      });
      await executor.execute(${JSON.stringify(job)}, {
        runId: ${JSON.stringify(orphanRun)}, caseId: "docker-case", deadlineMs: Date.now() + 90000,
        signal: new AbortController().signal, progress: () => {},
      });`,
    );
    const controller = spawn(process.execPath, [script], { stdio: ["ignore", "ignore", "pipe"] });
    let errors = "";
    controller.stderr.on("data", (chunk) => {
      errors += chunk;
    });
    try {
      await expect
        .poll(() => containersOf(orphanRun).length, { timeout: 30_000, interval: 250 })
        .toBe(1);
    } catch (error) {
      throw new Error(`Controller did not start a job: ${errors}`, { cause: error });
    } finally {
      controller.kill("SIGKILL");
    }
    expect(containersOf(orphanRun)).toHaveLength(1);
    expect(await executor.reapOrphans(orphanRun)).toBe(1);
    expect(containersOf(orphanRun)).toEqual([]);
  });

  test("reports the overhead of a job", async () => {
    const times: number[] = [];
    await execute("build", base);
    for (let i = 0; i < 5; i++) times.push((await execute("repro", base)).durationMs);
    console.info(`Container overhead per job, ms: ${times.join(", ")}`);
    expect(Math.min(...times)).toBeLessThan(10_000);
    expect(readdirSync(join(root, "state/tmp", runId))).toEqual([]);
  });

  test("patched steps: red fails, green passes, other paths are refused", async () => {
    const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
    const tree = tarOf({
      "src/lib.js": "exports.add = (a, b) => a - b;\n",
      "tests/lib.test.js": 'const { add } = require("../src/lib.js");\n',
      "index.js": "// target\n",
    });
    const file = (path: string, hunk: string, lines: string[]) =>
      [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, hunk, ...lines, ""].join(
        "\n",
      );
    const testDiff = file("tests/lib.test.js", "@@ -1,1 +1,3 @@", [
      ' const { add } = require("../src/lib.js");',
      '+if (add(1, 2) !== 3) { console.log("  1 failing"); process.exit(1); }',
      '+console.log("  1 passing");',
    ]);
    const fix = file("src/lib.js", "@@ -1,1 +1,1 @@", [
      "-exports.add = (a, b) => a - b;",
      "+exports.add = (a, b) => a + b;",
    ]);
    const elsewhere = file("index.js", "@@ -1,1 +1,1 @@", ["-// target", "+// changed"]);
    const manifest = { ...base, caseId: "docker-steps" };
    const step = (diffs: string[], build = ["true"]) => {
      const run = createStepRunner({
        executor,
        runId,
        source: async (_manifest, _commit, destination) => writeFileSync(destination, tree),
        repair: () => ({
          source: "src/lib.js",
          test: "tests/lib.test.js",
          testCommand: ["node", "{test}"],
        }),
      });
      const request = {
        step: (diffs.length < 2 ? "red" : "green") as "red" | "green",
        operation: "test" as const,
        ...{ base: commit, testPath: "tests/lib.test.js", diffs },
        diffSha256: diffs.map(sha256),
      };
      const deadlineMs = Date.now() + 60_000;
      const signal = new AbortController().signal;
      return run({ ...manifest, build }, request, { deadlineMs, signal });
    };

    const red = await step([testDiff]);
    expect(red).toMatchObject({ status: "failed", kind: "expected" });
    expect((await executor.evidence.get(red.evidenceRefs[0])).output).toBe("  1 failing\n");
    expect(await step([testDiff, fix])).toMatchObject({
      status: "passed",
      diffSha256: [sha256(testDiff), sha256(fix)],
    });
    expect(await step([testDiff], ["false"])).toMatchObject({ status: "failed", kind: "setup" });

    const evidence = readdirSync(join(root, "state/evidence")).length;
    expect(await step([testDiff, elsewhere])).toEqual({ status: "error", evidenceRefs: [] });
    expect(readdirSync(join(root, "state/evidence"))).toHaveLength(evidence);
    expect(containersOf(runId)).toEqual([]);
  });

  test.skipIf(process.env.KAB_NETWORK !== "1")(
    "prefetched modules reach offline jobs",
    async () => {
      const dependencies = { "is-number": "7.0.0" };
      const tarball = "https://registry.npmjs.org/is-number/-/is-number-7.0.0.tgz";
      const lock = {
        name: "target",
        lockfileVersion: 3,
        packages: {
          "": { name: "target", dependencies },
          "node_modules/is-number": { version: "7.0.0", resolved: tarball },
        },
      };
      const manifest = {
        ...base,
        caseId: "docker-deps",
        repro: ["node", "-e", "console.log(require('is-number')(5))"],
      };
      const input = {
        packageJson: JSON.stringify({ name: "target", dependencies }),
        packageLock: JSON.stringify(lock),
      };
      await executor.prefetchDependencies(manifest, context(), input);
      expect((await execute("build", manifest)).exitCode).toBe(0);
      expect(await execute("repro", manifest)).toMatchObject({ exitCode: 0, output: "true\n" });
    },
  );
});
