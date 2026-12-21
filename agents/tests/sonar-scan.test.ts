// Offline: a fake Docker client script and a fake fetch. No network, token or real scanner.
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SubmissionDenied, submissionKey, type Target } from "../src/integrations/sonar/index.js";
import {
  checkTreeTar,
  createSonarScanner,
  PRODUCT_PROJECT,
  SCANNER_IMAGE,
  type SonarScannerOptions,
} from "../src/integrations/sonar/scan.js";

const PROJECT = "khatri-viren_kab-toota-mustache";
const ORG = "khatri-viren";
const TOKEN = "tok-SECRET-0123456789";
const BASE = "b".repeat(40);
const expected = (candidate = "c".repeat(40), patchDigest = "d".repeat(64)): Target => ({
  project: PROJECT,
  base: BASE,
  candidate,
  patchDigest,
});

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kab-sonar-scan-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A minimal ustar archive. */
function tarOf(entries: { name: string; type?: string; body?: string }[]): Buffer {
  const blocks: Buffer[] = [];
  for (const { name, type = "0", body = "" } of entries) {
    const header = Buffer.alloc(512);
    header.write(name, 0, 100, "latin1");
    header.write("0000644\0", 100, "latin1");
    header.write("0000000\0", 108, "latin1");
    header.write("0000000\0", 116, "latin1");
    header.write(`${Buffer.byteLength(body).toString(8).padStart(11, "0")}\0`, 124, "latin1");
    header.write("00000000000\0", 136, "latin1");
    header.write(type, 156, "latin1");
    header.write("ustar\0", 257, "latin1");
    header.write("00", 263, "latin1");
    header.fill(" ", 148, 156);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "latin1");
    blocks.push(header);
    const data = Buffer.alloc(Math.ceil(Buffer.byteLength(body) / 512) * 512);
    data.write(body);
    blocks.push(data);
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

const FAKE_DOCKER = `#!${process.execPath}
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { join } = require("node:path");
const args = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(join(__dirname, "config.json")));
const record = (entry) => fs.appendFileSync(join(__dirname, "calls"), JSON.stringify(entry) + "\\n");
if (args[0] === "context") console.log("unix:///fake.sock");
else if (args[0] === "version") console.log("linux");
else if (args[0] === "image") console.log("sha256:" + "e".repeat(64));
else if (args[0] === "ps" || args[0] === "rm") {}
else if (args[0] === "run") {
  const at = args.indexOf("-c");
  const [nonce, marker, mode, , , version] = args.slice(at + 3);
  const mount = args.find((arg) => arg.includes("dst=/input"));
  const input = /src=([^,]+)/.exec(mount)[1];
  const token = process.env.SONAR_TOKEN;
  record({
    args,
    mode,
    version,
    inputs: fs.readdirSync(input).sort(),
    token: token !== undefined && createHash("sha256").update(token).digest("hex") === config.tokenHash,
  });
  process.stdin.resume();
  process.stdin.on("end", () => {
    process.stderr.write(nonce + " ready\\n");
    process.stdout.write("scanner chatter " + (token || "") + "\\n");
    if (config.exit !== 0) { process.exitCode = config.exit; return; }
    process.stdout.write(marker + " report\\nprojectKey=x\\nceTaskId=task-" + mode + "-" + version.slice(-4) + "\\n");
  });
}
`;

function fakeDocker(exit = 0): string {
  const dir = join(root, "fake");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "docker.cjs"), FAKE_DOCKER);
  chmodSync(join(dir, "docker.cjs"), 0o755);
  writeFileSync(join(dir, "calls"), "");
  const tokenHash = createHash("sha256").update(TOKEN).digest("hex");
  writeFileSync(join(dir, "config.json"), JSON.stringify({ exit, tokenHash }));
  return join(dir, "docker.cjs");
}

const runs = () =>
  readFileSync(join(root, "fake", "calls"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map(
      (line) =>
        JSON.parse(line) as { args: string[]; mode: string; version: string; inputs: string[] },
    );

function setup(over: Partial<SonarScannerOptions> = {}) {
  const log: string[] = [];
  const trees: string[] = [];
  const request = (async (url: string | URL) => {
    const taskId = new URL(String(url)).searchParams.get("id");
    log.push(`wait ${taskId}`);
    return new Response(
      JSON.stringify({ task: { id: taskId, componentKey: PROJECT, status: "SUCCESS" } }),
    );
  }) as typeof fetch;
  const options: SonarScannerOptions = {
    project: PROJECT,
    organization: ORG,
    token: TOKEN,
    stateDir: join(root, "state"),
    docker: over.docker ?? fakeDocker(),
    request,
    now: () => new Date("2026-12-20T00:00:00Z"),
    async tree(target, which, destination) {
      trees.push(`${which} ${target.candidate.slice(0, 1)}`);
      writeFileSync(destination, tarOf([{ name: "mustache.js", body: `// ${which}\n` }]));
    },
    ...over,
  };
  return { scanner: createSonarScanner(options), log, trees, options };
}

const context = () => ({
  signal: new AbortController().signal,
  deadlineMs: Date.now() + 30 * 60_000,
});

describe("createSonarScanner configuration", () => {
  it("refuses the product project, malformed settings and an unpinned image", () => {
    const options = setup().options;
    for (const over of [
      { project: PRODUCT_PROJECT },
      { project: `${PRODUCT_PROJECT}:sub` },
      { project: "" },
      { organization: "Bad Org" },
      { token: " " },
      { token: undefined },
      { stateDir: "relative" },
      { tree: undefined },
      { image: "sonarsource/sonar-scanner-cli:latest" },
    ]) {
      expect(() => createSonarScanner({ ...options, ...over } as never)).toThrow();
    }
    expect(SCANNER_IMAGE).toMatch(/@sha256:[a-f0-9]{64}$/);
  });

  it("denies another project before anything runs", async () => {
    const { scanner, trees } = setup();
    const other = { ...expected(), project: "khatri-viren_other" };
    await expect(scanner.submit(other, submissionKey(other), context())).rejects.toBeInstanceOf(
      SubmissionDenied,
    );
    const product = { ...expected(), project: PRODUCT_PROJECT };
    await expect(scanner.submit(product, submissionKey(product), context())).rejects.toBeInstanceOf(
      SubmissionDenied,
    );
    await expect(scanner.submit(expected(), "0".repeat(64), context())).rejects.toBeInstanceOf(
      SubmissionDenied,
    );
    await expect(scanner.lookup(other, submissionKey(other), context())).rejects.toBeInstanceOf(
      SubmissionDenied,
    );
    expect(trees).toEqual([]);
    expect(runs()).toEqual([]);
  });
});

describe("submission", () => {
  it("runs the baseline once, waits for it, then each candidate, and saves private receipts", async () => {
    const { scanner, log, trees } = setup();
    const first = expected();
    const key = submissionKey(first);
    expect(await scanner.lookup(first, key, context())).toBeNull();
    const saved = await scanner.submit(first, key, context());
    expect(saved).toEqual({ ...first, taskId: `task-candidate-${"c".repeat(4)}` });

    const second = expected("f".repeat(40), "a".repeat(64));
    await scanner.submit(second, submissionKey(second), context());

    const calls = runs();
    expect(calls.map((call) => [call.mode, call.version, call.inputs])).toEqual([
      ["base", `base-${BASE.slice(0, 12)}`, ["base.tar"]],
      ["candidate", `patch-${"c".repeat(12)}`, ["base.tar", "candidate.tar"]],
      ["candidate", `patch-${"f".repeat(12)}`, ["base.tar", "candidate.tar"]],
    ]);
    expect(trees).toEqual(["base c", "base c", "candidate c", "base f", "candidate f"]);
    // The baseline's Compute Engine task finished before each candidate upload.
    expect(log).toEqual(["wait task-base-bbbb", "wait task-base-bbbb"]);

    const dir = join(root, "state", "scans", key);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, "receipt.json")).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, "intent.json")).mode & 0o777).toBe(0o600);
    expect(existsSync(join(dir, "input"))).toBe(false);

    const args = calls[1].args;
    const at = (flag: string) => args[args.indexOf(flag) + 1];
    expect(args).toContain("--pull=never");
    expect(args).toContain("--read-only");
    expect(at("--network")).toBe("bridge");
    expect(at("--cap-drop")).toBe("ALL");
    expect(at("--user")).toBe("1000:1000");
    expect(at("--memory")).toBe(String(2 * 1024 ** 3));
    expect(args).toContain(`sha256:${"e".repeat(64)}`);
    const script = args[args.indexOf("-c") + 1];
    for (const setting of [
      "-Dsonar.host.url=https://sonarcloud.io",
      "-Dsonar.sources=.",
      "'-Dsonar.exclusions=node_modules/**,test/**'",
      "-Dsonar.tests=test",
      "-Dsonar.qualitygate.wait=false",
      '-Dsonar.scm.revision="$revision"',
    ]) {
      expect(script).toContain(setting);
    }
    expect(args.slice(args.indexOf("-c") + 5)).toEqual([
      "candidate",
      PROJECT,
      ORG,
      `patch-${"c".repeat(12)}`,
      "c".repeat(40),
      `${Date.parse("2026-12-20T00:00:00Z") / 1000} +0000`,
    ]);
  });

  it("keeps the token out of argv, records and errors, but gives it to the client", async () => {
    const { scanner } = setup();
    const first = expected();
    await scanner.submit(first, submissionKey(first), context());
    const raw = readFileSync(join(root, "fake", "calls"), "utf8");
    expect(raw).not.toContain(TOKEN);
    for (const call of runs()) {
      expect(call).toMatchObject({ token: true });
      expect(call.args.join(" ")).toContain("--env SONAR_TOKEN --");
    }
    const state = join(root, "state", "scans", submissionKey(first));
    for (const name of ["intent.json", "receipt.json"]) {
      expect(readFileSync(join(state, name), "utf8")).not.toContain(TOKEN);
    }

    const failing = setup({ docker: fakeDocker(3), stateDir: join(root, "other") }).scanner;
    const error = await failing
      .submit(first, submissionKey(first), context())
      .then(() => new Error("resolved"))
      .catch((caught: unknown) => caught as Error);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).not.toBe("resolved");
    expect(`${error.message} ${error.stack}`).not.toContain(TOKEN);
    expect(error.message).not.toContain(root);
  });

  it("does not replay an uncertain baseline upload after the scanner is reconstructed", async () => {
    const docker = fakeDocker(3);
    const { scanner, options } = setup({ docker });
    const first = expected();
    const key = submissionKey(first);
    // The baseline itself fails uncertainly: the candidate was certainly not sent.
    await expect(scanner.submit(first, key, context())).rejects.toBeInstanceOf(SubmissionDenied);
    expect(runs()).toHaveLength(1);

    // A fresh adapter models process restart. Even when Docker would now succeed, the durable
    // baseline intent without a receipt means the upload outcome is unknown and cannot be replayed.
    writeFileSync(join(root, "fake", "config.json"), JSON.stringify({ exit: 0, tokenHash: "" }));
    const resumed = createSonarScanner(options);
    await expect(resumed.lookup(first, key, context())).resolves.toBeNull();
    await expect(resumed.submit(first, key, context())).rejects.toBeInstanceOf(SubmissionDenied);
    expect(runs()).toHaveLength(1);
  });

  it("reports an uncertain candidate upload as a plain error and never repeats it", async () => {
    const docker = fakeDocker();
    const { scanner, options } = setup({ docker });
    const first = expected();
    const key = submissionKey(first);
    const second = expected("f".repeat(40), "a".repeat(64));
    await scanner.submit(second, submissionKey(second), context());
    // Now the scanner process fails after the candidate intent was saved.
    writeFileSync(join(root, "fake", "config.json"), JSON.stringify({ exit: 3, tokenHash: "" }));
    const failed = await scanner.submit(first, key, context()).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(Error);
    expect(failed).not.toBeInstanceOf(SubmissionDenied);
    expect(runs()).toHaveLength(3);

    writeFileSync(join(root, "fake", "config.json"), JSON.stringify({ exit: 0, tokenHash: "" }));
    const again = createSonarScanner(options);
    expect(await again.lookup(first, key, context())).toBeNull();
    const retried = await again.submit(first, key, context()).catch((error: unknown) => error);
    expect(retried).toBeInstanceOf(Error);
    expect(retried).not.toBeInstanceOf(SubmissionDenied);
    expect(runs()).toHaveLength(3);
  });

  it("reuses a saved receipt through lookup and submit without running again", async () => {
    const { scanner, options } = setup();
    const first = expected();
    const key = submissionKey(first);
    const saved = await scanner.submit(first, key, context());
    const fresh = createSonarScanner(options);
    expect(await fresh.lookup(first, key, context())).toEqual(saved);
    expect(await fresh.submit(first, key, context())).toEqual(saved);
    expect(runs()).toHaveLength(2);
  });

  it("denies unsafe trees before any intent or container", async () => {
    for (const entries of [
      [{ name: "link.js", type: "2" }],
      [{ name: "../escape.js" }],
      [{ name: "/abs.js" }],
      [{ name: "sonar-project.properties", body: "sonar.host.url=x" }],
      [{ name: ".git/config" }],
      [{ name: "a.js", type: "x" }],
      [],
    ]) {
      const { scanner } = setup({
        stateDir: join(root, `state-${Math.random()}`),
        async tree(_target, _which, destination) {
          writeFileSync(destination, tarOf(entries));
        },
      });
      const first = expected();
      await expect(scanner.submit(first, submissionKey(first), context())).rejects.toBeInstanceOf(
        SubmissionDenied,
      );
    }
    expect(runs()).toEqual([]);
  });

  it("accepts a plain tree with directories and a global header", async () => {
    const file = join(root, "ok.tar");
    writeFileSync(
      file,
      tarOf([
        { name: "pax_global_header", type: "g", body: "52 comment=abc\n" },
        { name: "test/", type: "5" },
        { name: "test/partial-test.js", body: "x\n" },
      ]),
    );
    await expect(checkTreeTar(file)).resolves.toBeUndefined();
  });
});
