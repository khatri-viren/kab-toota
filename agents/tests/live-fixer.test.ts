// Offline: every repository here is a temporary local Git repository built by the test.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import type { RegressionCase } from "../../contracts/index.js";
import { FixerError, repairPrompt } from "../src/fixer/index.js";
import {
  LiveFixerError,
  type LiveFixerErrorCode,
  loadCulpritDiff,
  loadRepairFiles,
  readSymptom,
} from "../src/fixer/live.js";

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

function git(cwd: string, args: string[], input?: string | Buffer): string {
  const stdio = "pipe" as const;
  return execFileSync("git", args, { cwd, env: ENV, input, stdio, encoding: "utf8" }).trim();
}

type Content = string | Buffer;
type Entry = Content | { mode: string; data: Content } | { mode: "160000"; commit: string };
interface Spec {
  name: string;
  /** Changes relative to the previous commit; `null` deletes. */
  files: Record<string, Entry | null>;
}

const LATER_MARK = "LATER_COMMIT_ANSWER";
const LIB = "export function add(a, b) {\n  return a - b;\n}\n";
const LIB_TEST = 'import { add } from "../src/lib.js";\nadd(1, 1);\n';
const MUSTACHE = "function render() {\n  return 'wrong';\n}\n";
const MUSTACHE_TEST = "describe('partials', function () {});\n";

function buildRepository(dir: string, specs: Spec[]): Record<string, string> {
  git(tmp, ["init", "--quiet", "--bare", "--initial-branch=main", dir]);
  const chunks: Buffer[] = [];
  const put = (text: string) => chunks.push(Buffer.from(text));
  const data = (content: Content) => {
    const bytes = Buffer.from(content);
    put(`data ${bytes.length}\n`);
    chunks.push(bytes, Buffer.from("\n"));
  };
  specs.forEach(({ name, files }, index) => {
    put(`commit refs/heads/main\nmark :${index + 1}\n`);
    put(`committer Test <test@example.com> ${1700000000 + index * 60} +0000\n`);
    data(`commit ${name}`);
    if (index > 0) put(`from :${index}\n`);
    for (const [path, entry] of Object.entries(files)) {
      if (entry === null) {
        put(`D ${path}\n`);
      } else if (typeof entry === "object" && "commit" in entry) {
        put(`M 160000 ${entry.commit} ${path}\n`);
      } else {
        const { mode, data: content } =
          typeof entry === "string" || Buffer.isBuffer(entry)
            ? { mode: "100644", data: entry }
            : entry;
        put(`M ${mode} inline ${path}\n`);
        data(content);
      }
    }
    put("\n");
  });
  const marks = join(tmp, `marks-${counter++}`);
  git(dir, ["fast-import", "--quiet", `--export-marks=${marks}`], Buffer.concat(chunks));
  const ids: Record<string, string> = {};
  for (const line of fs.readFileSync(marks, "utf8").trim().split("\n")) {
    const [mark, id] = line.split(" ");
    ids[specs[Number(mark.slice(1)) - 1].name] = id;
  }
  return ids;
}

let tmp: string;
let counter = 0;
let mirror: string;
let ids: Record<string, string>;
const OTHER_COMMIT = "1".repeat(40);

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "kab-live-fixer-")));
  mirror = join(tmp, "mirror.git");
  ids = buildRepository(mirror, [
    { name: "good", files: { "src/lib.js": "// older\n", "README.md": "readme\n" } },
    {
      name: "bad",
      files: {
        "src/lib.js": LIB,
        "src/deep/a/b.ts": "export const b = 1;\n",
        "src/empty.js": "",
        "src/big.js": `// ${"x".repeat(25 * 1024)}\n`,
        "src/binary.js": Buffer.from([0x61, 0x00, 0x62, 0x0a]),
        "src/latin1.js": Buffer.from([0x63, 0xff, 0xfe, 0x0a]),
        "src/link.js": { mode: "120000", data: "lib.js" },
        "src/exec.js": { mode: "100755", data: "export {};\n" },
        "src/sub.js": { mode: "160000", commit: OTHER_COMMIT },
        "src/dir.js/inner.js": "export {};\n",
        "src/lnk": { mode: "120000", data: "deep/a" },
        "tests/lib.test.js": LIB_TEST,
        "tests/ts.test.ts": "export {};\n",
        "tests/link.test.js": { mode: "120000", data: "lib.test.js" },
        "mustache.js": MUSTACHE,
        "test/render-test.js": MUSTACHE_TEST,
        "test/helper.js": "export {};\n",
        "test/link-test.js": { mode: "120000", data: "render-test.js" },
      },
    },
    {
      name: "later",
      files: {
        "src/lib.js": `// ${LATER_MARK}\n`,
        "tests/lib.test.js": `// ${LATER_MARK}\n`,
        "src/after.js": "export {};\n",
      },
    },
  ]);
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const manifest = (over: Partial<RegressionCase> = {}): RegressionCase => ({
  schemaVersion: 1,
  caseId: "unit-case",
  repository: "https://example.invalid/target.git",
  good: ids.good,
  bad: ids.bad,
  runtime: "node@24.8.0",
  build: ["node", "--check", "x.js"],
  repro: ["node", "/case/repro.mjs"],
  suite: ["node", "run-suite.js"],
  failureSignature: "SIGNATURE",
  timeoutMs: 1000,
  ...over,
});
const mustacheManifest = () => manifest({ caseId: "mustache-indented-partial-lambda" });
const signal = () => new AbortController().signal;
const OK = { source: "src/lib.js", test: "tests/lib.test.js" };

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (reason) => reason,
  );
}
async function expectCode(promise: Promise<unknown>, code: LiveFixerErrorCode) {
  const error = await rejection(promise);
  expect(error).toBeInstanceOf(LiveFixerError);
  expect((error as LiveFixerError).code).toBe(code);
  return error as LiveFixerError;
}

describe("loadRepairFiles", () => {
  it("returns the exact committed bytes at the pinned bad commit", async () => {
    const files = await loadRepairFiles(manifest(), mirror, OK, signal());
    expect(files).toEqual({
      source: { path: "src/lib.js", content: LIB },
      test: { path: "tests/lib.test.js", content: LIB_TEST },
    });
    expect(JSON.stringify(files)).not.toContain(LATER_MARK);
  });

  it("reads typescript and nested files", async () => {
    const files = await loadRepairFiles(
      manifest(),
      mirror,
      { source: "src/deep/a/b.ts", test: "tests/ts.test.ts" },
      signal(),
    );
    expect(files.source.content).toBe("export const b = 1;\n");
    expect(files.test.content).toBe("export {};\n");
  });

  it("produces input the fixer accepts", async () => {
    const files = await loadRepairFiles(manifest(), mirror, OK, signal());
    const prompt = repairPrompt({
      investigation: synthetic("run-1").InvestigationResult,
      attempt: 1,
      feedback: null,
      ...files,
    });
    expect(prompt).toContain("src/lib.js");
  });

  it("uses the mustache paths only for the mustache case", async () => {
    const paths = { source: "mustache.js", test: "test/render-test.js" };
    const files = await loadRepairFiles(mustacheManifest(), mirror, paths, signal());
    expect(files.source).toEqual({ path: "mustache.js", content: MUSTACHE });
    expect(files.test).toEqual({ path: "test/render-test.js", content: MUSTACHE_TEST });
    await expectCode(loadRepairFiles(manifest(), mirror, paths, signal()), "invalid_path");
    // The mustache case accepts only those two files: generic paths are refused, alone or mixed.
    const generics = [
      OK,
      { source: "mustache.js", test: "tests/lib.test.js" },
      { source: "src/lib.js", test: "test/render-test.js" },
    ];
    for (const refused of generics) {
      await expectCode(
        loadRepairFiles(mustacheManifest(), mirror, refused, signal()),
        "invalid_path",
      );
    }
  });

  it("serves the pinned commit even when the mirror has replace refs for the blob", async () => {
    const copy = join(tmp, `replace-${counter++}.git`);
    git(tmp, ["clone", "--quiet", "--bare", mirror, copy]);
    const original = git(copy, ["rev-parse", `${ids.bad}:src/lib.js`]);
    const forged = git(copy, ["hash-object", "-w", "--stdin"], "forged\n");
    git(copy, ["replace", original, forged]);
    const files = await loadRepairFiles(manifest(), copy, OK, signal());
    expect(files.source.content).toBe(LIB);
  });

  it("does not run manifest commands or inherit hostile Git environment", async () => {
    const marker = join(tmp, "marker");
    const hostile = manifest({
      build: ["touch", marker],
      repro: ["touch", marker],
      suite: ["touch", marker],
    });
    vi.stubEnv("GIT_DIR", join(tmp, "nowhere"));
    vi.stubEnv("GIT_ALTERNATE_OBJECT_DIRECTORIES", join(tmp, "nowhere"));
    vi.stubEnv("GIT_CONFIG_COUNT", "1");
    vi.stubEnv("GIT_CONFIG_KEY_0", "core.bare");
    vi.stubEnv("GIT_CONFIG_VALUE_0", "false");
    vi.stubEnv("GIT_EXTERNAL_DIFF", marker);
    const files = await loadRepairFiles(hostile, mirror, OK, signal());
    expect(files.source.content).toBe(LIB);
    expect(fs.existsSync(marker)).toBe(false);
  });

  it("removes its temporary history and leaves the mirror unchanged", async () => {
    const scratch = join(tmp, `scratch-${counter++}`);
    fs.mkdirSync(scratch);
    vi.stubEnv("TMPDIR", scratch);
    const before = git(mirror, ["for-each-ref"]);
    await loadRepairFiles(manifest(), mirror, OK, signal());
    await rejection(
      loadRepairFiles(manifest(), mirror, { ...OK, test: "tests/nope.js" }, signal()),
    );
    expect(fs.readdirSync(scratch)).toEqual([]);
    expect(git(mirror, ["for-each-ref"])).toBe(before);
  });

  describe("paths", () => {
    const bad = [
      "/src/lib.js",
      "../src/lib.js",
      "src/../src/lib.js",
      "src/./lib.js",
      "src//lib.js",
      "src/lib.js/",
      "src\\lib.js",
      "src/lib.json",
      "src/lib.mjs",
      "src/lib",
      "src/.hidden.js",
      "src/node_modules/x.js",
      "src/a/b/c/d.js",
      "SRC/lib.js",
      "src/lib.js\n",
      "src/li\0b.js",
      "src/lïb.js",
      "src/lib js.js",
      ":(glob)src/*.js",
      "src/*.js",
      "-src/lib.js",
      "tests/lib.test.js",
      "mustache.js",
      `src/${"a".repeat(120)}.js`,
      "",
    ];
    it.each(bad)("rejects source path %j", async (source) => {
      await expectCode(
        loadRepairFiles(manifest(), mirror, { ...OK, source }, signal()),
        "invalid_path",
      );
    });
    it.each([
      "/tests/lib.test.js",
      "tests/../src/lib.js",
      "tests/lib.test.json",
      "tests/node_modules/x.js",
      "src/lib.js",
      "test/helper.js",
      "test/link-test.js",
      "test/other-test.js",
      "test/sub/a-test.js",
      "test/Partial-test.js",
      "test/../mustache.js",
      "test/partial-test.mjs",
      "test/.-test.js",
      "tests/lib.test.js\0",
    ])("rejects test path %j", async (test) => {
      await expectCode(
        loadRepairFiles(mustacheManifest(), mirror, { source: "mustache.js", test }, signal()),
        "invalid_path",
      );
    });
    it.each([
      "src/lib.js",
      "src/deep/a/b.ts",
      "mustache.ts",
      "lib/mustache.js",
      "test/render-test.js",
    ])("rejects mustache-case source path %j", async (source) => {
      await expectCode(
        loadRepairFiles(
          mustacheManifest(),
          mirror,
          { source, test: "test/render-test.js" },
          signal(),
        ),
        "invalid_path",
      );
    });
    it("rejects other mustache-case paths", async () => {
      const cases = [
        { source: "lib/mustache.js", test: "test/render-test.js" },
        { source: "mustache.js", test: "test/helper.js" },
        { source: "test/render-test.js", test: "test/render-test.js" },
        { source: "Mustache.js", test: "test/render-test.js" },
        { source: "mustache.js", test: "test/link-test.js" },
        { source: "mustache.js", test: "test/sub/x-test.js" },
        { source: "mustache.js", test: "test/-test.js" },
      ];
      for (const paths of cases) {
        await expectCode(
          loadRepairFiles(mustacheManifest(), mirror, paths, signal()),
          "invalid_path",
        );
      }
    });
    it("rejects non-string paths", async () => {
      for (const source of [1, ["src/lib.js"], { toString: () => "src/lib.js" }, null]) {
        await expectCode(
          loadRepairFiles(manifest(), mirror, { ...OK, source } as never, signal()),
          "invalid_path",
        );
      }
    });
    it("rejects malformed path objects", async () => {
      const shapes = [
        null,
        undefined,
        "src/lib.js",
        { source: "src/lib.js" },
        { ...OK, extra: "src/x.js" },
      ];
      for (const shape of shapes) {
        await expectCode(
          loadRepairFiles(manifest(), mirror, shape as never, signal()),
          "invalid_input",
        );
      }
    });
  });

  describe("manifest", () => {
    it("rejects invalid manifests", async () => {
      const shapes = [
        null,
        {},
        { ...manifest(), extra: 1 },
        manifest({ bad: "abc" }),
        manifest({ bad: ids.bad.toUpperCase() }),
        manifest({ bad: `${ids.bad}\n` }),
        manifest({ bad: ids.bad.slice(0, 12) }),
        manifest({ bad: "--all" }),
        manifest({ caseId: "../escape" }),
      ];
      for (const shape of shapes) {
        await expectCode(loadRepairFiles(shape as never, mirror, OK, signal()), "invalid_input");
      }
    });

    it("rejects a commit the mirror does not have", async () => {
      await expectCode(
        loadRepairFiles(manifest({ bad: OTHER_COMMIT }), mirror, OK, signal()),
        "missing_commit",
      );
    });

    it("rejects an ID that is not a commit", async () => {
      const blob = git(mirror, ["rev-parse", `${ids.bad}:src/lib.js`]);
      const tree = git(mirror, ["rev-parse", `${ids.bad}^{tree}`]);
      for (const id of [blob, tree]) {
        await expectCode(
          loadRepairFiles(manifest({ bad: id }), mirror, OK, signal()),
          "missing_commit",
        );
      }
    });

    it("rejects an unrelated, reversed or identical endpoint pair", async () => {
      const pairs = [
        { good: OTHER_COMMIT },
        { good: ids.bad, bad: ids.good },
        { good: ids.bad, bad: ids.bad },
      ];
      for (const pair of pairs) {
        const code = pair.good === OTHER_COMMIT ? "missing_commit" : "bad_history";
        await expectCode(loadRepairFiles(manifest(pair), mirror, OK, signal()), code);
      }
    });

    it("uses the pinned commit, not the mirror's branch tip", async () => {
      const later = await loadRepairFiles(manifest({ bad: ids.later }), mirror, OK, signal());
      expect(later.source.content).toContain(LATER_MARK);
      const pinned = await loadRepairFiles(manifest({ bad: ids.bad }), mirror, OK, signal());
      expect(pinned.source.content).toBe(LIB);
    });
  });

  describe("mirror", () => {
    it("rejects remote locations and missing paths", async () => {
      for (const repository of [
        "https://example.invalid/target.git",
        "git@example.invalid:o/r.git",
        join(tmp, "absent.git"),
        "",
      ]) {
        await expectCode(loadRepairFiles(manifest(), repository, OK, signal()), "invalid_input");
      }
      await expectCode(loadRepairFiles(manifest(), 7 as never, OK, signal()), "invalid_input");
      await expectCode(loadRepairFiles(manifest(), `${mirror}\0`, OK, signal()), "invalid_input");
    });

    it("rejects a plain directory, a file and a non-bare checkout", async () => {
      const plain = join(tmp, `plain-${counter++}`);
      fs.mkdirSync(plain);
      const file = join(plain, "file");
      fs.writeFileSync(file, "x");
      const checkout = join(tmp, `checkout-${counter++}`);
      git(tmp, ["clone", "--quiet", mirror, checkout]);
      for (const repository of [plain, file, checkout]) {
        await expectCode(loadRepairFiles(manifest(), repository, OK, signal()), "invalid_input");
      }
    });

    it("does not follow a symlinked mirror into a checkout", async () => {
      const checkout = join(tmp, `checkout-${counter++}`);
      git(tmp, ["clone", "--quiet", mirror, checkout]);
      const link = join(tmp, `link-${counter++}`);
      fs.symlinkSync(checkout, link);
      await expectCode(loadRepairFiles(manifest(), link, OK, signal()), "invalid_input");
    });
  });

  describe("entries", () => {
    it("rejects symlinks, executables, submodules and directories", async () => {
      for (const source of ["src/link.js", "src/exec.js", "src/sub.js", "src/dir.js"]) {
        await expectCode(
          loadRepairFiles(manifest(), mirror, { ...OK, source }, signal()),
          "unsafe_file",
        );
      }
      await expectCode(
        loadRepairFiles(manifest(), mirror, { ...OK, test: "tests/link.test.js" }, signal()),
        "unsafe_file",
      );
      // Symlinks at the two mustache exception paths are refused too.
      const linked = join(tmp, `linked-${counter++}.git`);
      const pair = buildRepository(linked, [
        { name: "good", files: { "README.md": "readme\n" } },
        {
          name: "bad",
          files: {
            "mustache.js": { mode: "120000", data: "other.js" },
            "other.js": MUSTACHE,
            "test/render-test.js": { mode: "120000", data: "other.js" },
          },
        },
      ]);
      const linkedCase = { ...mustacheManifest(), good: pair.good, bad: pair.bad };
      const mustache = { source: "mustache.js", test: "test/render-test.js" };
      await expectCode(loadRepairFiles(linkedCase, linked, mustache, signal()), "unsafe_file");
    });

    it("does not traverse a symlinked directory", async () => {
      await expectCode(
        loadRepairFiles(manifest(), mirror, { ...OK, source: "src/lnk/b.ts" }, signal()),
        "missing_file",
      );
    });

    it("rejects missing files and files that exist only after the pinned commit", async () => {
      for (const source of ["src/nope.js", "src/after.js"]) {
        await expectCode(
          loadRepairFiles(manifest(), mirror, { ...OK, source }, signal()),
          "missing_file",
        );
      }
      await expectCode(
        loadRepairFiles(manifest({ bad: ids.good }), mirror, OK, signal()),
        "bad_history",
      );
      await expectCode(
        loadRepairFiles(
          manifest({ good: ids.good, bad: ids.bad }),
          mirror,
          { ...OK, test: "tests/ts.test.js" },
          signal(),
        ),
        "missing_file",
      );
    });

    it("rejects empty, oversized, binary and non-UTF-8 content", async () => {
      for (const source of ["src/empty.js", "src/big.js", "src/binary.js", "src/latin1.js"]) {
        await expectCode(
          loadRepairFiles(manifest(), mirror, { ...OK, source }, signal()),
          "invalid_content",
        );
      }
    });
  });

  describe("errors and cancellation", () => {
    it("never echoes paths, commits or Git output", async () => {
      const secret = join(tmp, "absent-mirror.git");
      const errors = [
        await rejection(loadRepairFiles(manifest(), secret, OK, signal())),
        await rejection(loadRepairFiles(manifest({ bad: OTHER_COMMIT }), mirror, OK, signal())),
        await rejection(
          loadRepairFiles(manifest(), mirror, { ...OK, source: "src/link.js" }, signal()),
        ),
        await rejection(
          loadRepairFiles(manifest(), mirror, { ...OK, source: "src/nope.js" }, signal()),
        ),
      ];
      for (const error of errors) {
        const text = `${(error as Error).message} ${(error as Error).stack}`;
        expect(text).not.toContain(tmp);
        expect(text).not.toContain(OTHER_COMMIT);
        expect(text).not.toContain("link.js");
        expect(text).not.toContain("nope.js");
        expect((error as Error).cause).toBeUndefined();
        expect(error).not.toBeInstanceOf(FixerError);
      }
    });

    it("rejects immediately with the reason of an aborted signal", async () => {
      const controller = new AbortController();
      const reason = new Error("stop");
      controller.abort(reason);
      expect(await rejection(loadRepairFiles(manifest(), mirror, OK, controller.signal))).toBe(
        reason,
      );
    });

    it("cancels in flight and cleans up", async () => {
      const scratch = join(tmp, `scratch-${counter++}`);
      fs.mkdirSync(scratch);
      vi.stubEnv("TMPDIR", scratch);
      const controller = new AbortController();
      const reason = new Error("cancelled");
      const pending = rejection(loadRepairFiles(manifest(), mirror, OK, controller.signal));
      controller.abort(reason);
      expect(await pending).toBe(reason);
      expect(fs.readdirSync(scratch)).toEqual([]);
    });
  });
});

describe("loadCulpritDiff", () => {
  const small = () => {
    const dir = join(tmp, `small-${counter++}.git`);
    const commits = buildRepository(dir, [
      { name: "good", files: { "src/lib.js": LIB } },
      { name: "parent", files: { "README.md": "readme\n" } },
      { name: "culprit", files: { "src/lib.js": LIB.replace("a - b", "a * b") } },
      { name: "bad", files: { "README.md": "more\n" } },
      { name: "later", files: { "src/lib.js": `// ${LATER_MARK}\n` } },
    ]);
    const item = manifest({ good: commits.good, bad: commits.bad });
    return { dir, item, boundary: { culprit: commits.culprit, parent: commits.parent } };
  };

  it("returns exactly the culprit's change and nothing later", async () => {
    const { dir, item, boundary } = small();
    const diff = await loadCulpritDiff(item, dir, boundary, signal());
    expect(diff).toContain("diff --git a/src/lib.js b/src/lib.js");
    expect(diff).toContain("-  return a - b;\n+  return a * b;");
    expect(diff).not.toContain("README");
    expect(diff).not.toContain(LATER_MARK);
  });

  it("returns null for oversized, unknown or invalid input instead of failing the repair", async () => {
    const { dir, item, boundary } = small();
    // good..bad in the shared mirror adds a 25 KiB file: too large to send.
    const large = { culprit: ids.bad, parent: ids.good };
    expect(await loadCulpritDiff(manifest(), mirror, large, signal())).toBeNull();
    for (const bad of [
      { culprit: OTHER_COMMIT, parent: boundary.parent },
      { culprit: "abc", parent: boundary.parent },
      { culprit: boundary.culprit, parent: "" },
      null,
    ]) {
      expect(await loadCulpritDiff(item, dir, bad as never, signal())).toBeNull();
    }
    expect(await loadCulpritDiff(item, join(tmp, "absent.git"), boundary, signal())).toBeNull();
  });

  it("rejects with the reason of an aborted signal", async () => {
    const { dir, item, boundary } = small();
    const controller = new AbortController();
    const reason = new Error("stop");
    controller.abort(reason);
    expect(await rejection(loadCulpritDiff(item, dir, boundary, controller.signal))).toBe(reason);
  });
});

describe("readSymptom", () => {
  const caseDir = (files: Record<string, string>) => {
    const dir = join(tmp, `case-${counter++}`);
    fs.mkdirSync(dir);
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(join(dir, name), text);
    return dir;
  };

  it("returns the repro's leading comment block", async () => {
    const dir = caseDir({
      "repro.mjs":
        "#!/usr/bin/env node\n// Symptom: adding subtracts.\n// Expected: 1 + 1 is 2.\nimport x from 'y';\n// later\n",
    });
    expect(await readSymptom(manifest(), dir)).toBe(
      "Symptom: adding subtracts.\nExpected: 1 + 1 is 2.",
    );
  });

  it("returns null without a single safe /case file with a comment", async () => {
    const dir = caseDir({ "repro.mjs": "import x from 'y';\n", "note.mjs": "// hi\n" });
    fs.symlinkSync(join(dir, "note.mjs"), join(dir, "link.mjs"));
    expect(await readSymptom(manifest(), dir)).toBeNull();
    expect(await readSymptom(manifest(), undefined)).toBeNull();
    for (const repro of [
      ["node", "run.js"],
      ["node", "/case/missing.mjs"],
      ["node", "/case/link.mjs"],
      ["node", "/case/../note.mjs"],
      ["node", "/case/note.mjs", "/case/repro.mjs"],
    ]) {
      expect(await readSymptom(manifest({ repro }), dir)).toBeNull();
    }
    expect(await readSymptom(manifest({ repro: ["node", "/case/note.mjs"] }), dir)).toBe("hi");
  });
});
