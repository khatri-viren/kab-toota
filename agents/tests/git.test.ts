import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  type BisectSession,
  type History,
  HistoryError,
  type HistoryErrorCode,
  openHistory,
  type ProbeResult,
} from "../src/git/index.js";

const ENV = {
  PATH: process.env.PATH,
  LC_ALL: "C",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_AUTHOR_DATE: "1700000000 +0000",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_COMMITTER_DATE: "1700000000 +0000",
};

let root: string;
let counter = 0;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "kab-git-")));
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const fresh = (name = "dir") => {
  counter += 1;
  return join(root, `${name}-${counter}`);
};

function git(cwd: string, args: string[], input?: string): string {
  const stdio = "pipe" as const;
  return execFileSync("git", args, { cwd, env: ENV, input, stdio, encoding: "utf8" }).trim();
}

interface Spec {
  name: string;
  /** First parent first. Defaults to the previous commit. */
  parents?: string[];
  files?: Record<string, string | { mode: string; data: string }>;
  date?: number;
}

interface Repo {
  dir: string;
  ids: Record<string, string>;
}

/** Creates a bare repository whose `main` is the last commit. */
function repo(specs: Spec[], dir = fresh("source")): Repo {
  git(root, ["init", "--quiet", "--bare", "--initial-branch=main", dir]);
  const marks = new Map(specs.map(({ name }, index) => [name, index + 1]));
  const data = (text: string) => `data ${Buffer.byteLength(text)}\n${text}\n`;
  let stream = "";
  specs.forEach(({ name, parents, files, date }, index) => {
    const from = parents ?? (index > 0 ? [specs[index - 1].name] : []);
    if (from.length === 0) stream += "reset refs/heads/main\n\n";
    stream += `commit refs/heads/main\nmark :${index + 1}\n`;
    stream += `committer Test <test@example.com> ${date ?? 1700000000 + index * 60} +0000\n`;
    stream += data(`commit ${name}`);
    from.forEach((parent, i) => {
      stream += `${i === 0 ? "from" : "merge"} :${marks.get(parent)}\n`;
    });
    for (const [path, file] of Object.entries(files ?? { [`${name}.txt`]: `${name}\n` })) {
      const { mode, data: text } = typeof file === "string" ? { mode: "100644", data: file } : file;
      stream += `M ${mode} inline ${path}\n${data(text)}`;
    }
    stream += "\n";
  });
  const exported = fresh("marks");
  git(dir, ["fast-import", "--quiet", `--export-marks=${exported}`], stream);
  const ids: Record<string, string> = {};
  for (const line of fs.readFileSync(exported, "utf8").trim().split("\n")) {
    const [mark, id] = line.split(" ");
    ids[specs[Number(mark.slice(1)) - 1].name] = id;
  }
  return { dir, ids };
}

const linear = (count: number, date?: (index: number) => number) =>
  repo(Array.from({ length: count }, (_, i) => ({ name: `c${i}`, date: date?.(i) })));

const open = (source: Repo, good: string, bad: string, dir = fresh("restricted")) =>
  openHistory({ source: source.dir, good: source.ids[good], bad: source.ids[bad], dir });

async function expectCode(promise: Promise<unknown>, code: HistoryErrorCode) {
  const error = await promise.then(
    () => undefined,
    (reason) => reason,
  );
  expect(error).toBeInstanceOf(HistoryError);
  expect(error.code).toBe(code);
}

/** Path, type, mode, mtime and content hash of everything below a directory. */
function snapshot(dir: string): string[] {
  return (fs.readdirSync(dir, { recursive: true }) as string[]).sort().map((name) => {
    const path = join(dir, name);
    const stat = fs.lstatSync(path);
    const content = stat.isSymbolicLink()
      ? fs.readlinkSync(path)
      : stat.isFile()
        ? createHash("sha256").update(fs.readFileSync(path)).digest("hex")
        : "";
    return [name, stat.mode, stat.mtimeMs, content].join(" ");
  });
}

type Judge = (commit: string) => ProbeResult;

async function investigate(session: BisectSession, judge: Judge) {
  for (let probes = 0; ; probes += 1) {
    const step = await session.next();
    if (step.state !== "probe") return { step, probes };
    await session.mark(step.commit, judge(step.commit));
  }
}

/**
 * What Git itself wrote in its log when it finished. Git 2.39 writes `# first bad commit:`;
 * newer versions quote the term, as in `# first 'bad' commit:`.
 */
function gitVerdict(log: string) {
  const ids = (prefix: string) =>
    [...log.matchAll(new RegExp(`^# ${prefix}first '?bad'? commit: \\[([0-9a-f]+)\\]`, "gm"))].map(
      (m) => m[1],
    );
  return { found: ids(""), possible: ids("possible ") };
}

describe("openHistory rejections", () => {
  it("rejects missing, abbreviated and non-commit IDs", async () => {
    const source = linear(3);
    const { c0, c2 } = source.ids;
    const tree = git(source.dir, ["rev-parse", `${c0}^{tree}`]);
    for (const wrong of ["1".repeat(40), c0.slice(0, 12), "main", "--all", tree]) {
      const dir = fresh();
      await expectCode(
        openHistory({ source: source.dir, good: wrong, bad: c2, dir }),
        "missing_commit",
      );
      await expectCode(
        openHistory({ source: source.dir, good: c0, bad: wrong, dir }),
        "missing_commit",
      );
      expect(fs.existsSync(dir)).toBe(false);
    }
  });

  it("rejects equal, reversed and unrelated endpoints", async () => {
    const source = repo([
      { name: "base" },
      { name: "left" },
      { name: "right", parents: ["base"] },
      { name: "island", parents: [] },
    ]);
    for (const [good, bad] of [
      ["left", "left"],
      ["left", "base"],
      ["left", "right"],
      ["island", "right"],
    ]) {
      await expectCode(open(source, good, bad), "not_ancestor");
    }
  });

  it("rejects a good commit that was merged from a side branch", async () => {
    const source = repo([
      { name: "base" },
      { name: "side" },
      { name: "main", parents: ["base"] },
      { name: "merge", parents: ["main", "side"] },
      { name: "tip" },
    ]);
    await expectCode(open(source, "side", "tip"), "unsupported_history");
    await expectCode(open(source, "side", "merge"), "unsupported_history");
    expect((await open(source, "base", "tip")).commits).toHaveLength(4);
  });

  it("rejects shallow sources and paths that are not repositories", async () => {
    const source = linear(4);
    const shallow = fresh("shallow");
    git(root, ["clone", "--quiet", "--depth=2", `file://${source.dir}`, shallow]);
    await expectCode(open({ ...source, dir: shallow }, "c2", "c3"), "shallow_source");

    const nested = join(shallow, "nested");
    fs.mkdirSync(nested);
    await expectCode(open({ ...source, dir: nested }, "c2", "c3"), "git_failed");
    await expectCode(open({ ...source, dir: fresh() }, "c2", "c3"), "git_failed");
  });

  it("refuses an occupied directory or one inside the source, and leaves both alone", async () => {
    const source = linear(2);
    const occupied = fresh();
    fs.mkdirSync(occupied);
    fs.writeFileSync(join(occupied, "keep"), "mine");
    await expect(open(source, "c0", "c1", occupied)).rejects.toThrow("not empty");
    expect(fs.readdirSync(occupied)).toEqual(["keep"]);

    const before = snapshot(source.dir);
    await expect(open(source, "c0", "c1", join(source.dir, "x", "y"))).rejects.toThrow("inside");
    expect(snapshot(source.dir)).toEqual(before);
  });

  it("accepts an empty directory and empties it again after a failure", async () => {
    const source = linear(2);
    const dir = fresh();
    fs.mkdirSync(dir);
    await expectCode(open(source, "c1", "c0", dir), "not_ancestor");
    expect(fs.readdirSync(dir)).toEqual([]);
    expect((await open(source, "c0", "c1", dir)).dir).toBe(dir);
  });

  it("stops with the abort reason", async () => {
    const source = linear(2);
    const controller = new AbortController();
    const dir = fresh();
    const { c0: good, c1: bad } = source.ids;
    const { signal } = controller;
    const pending = openHistory({ source: source.dir, good, bad, dir, signal });
    // Abort at once, not after a delay: a fast machine can finish before any timer fires.
    controller.abort(new Error("stopped"));
    await expect(pending).rejects.toThrow("stopped");
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe("isolation", () => {
  it("holds only the bad commit's ancestry and leaves a dirty checkout untouched", async () => {
    const origin = linear(6);
    const checkout = fresh("checkout:with colon");
    git(root, ["clone", "--quiet", origin.dir, checkout]);
    git(checkout, ["tag", "v1", origin.ids.c1]);
    git(checkout, ["tag", "-a", "-m", "fixed", "v2", origin.ids.c5]);
    const loose = git(checkout, ["hash-object", "-w", "--stdin"], "unreferenced");
    const tag = git(checkout, ["rev-parse", "v2"]);
    fs.writeFileSync(join(checkout, "c0.txt"), "dirty\n");
    fs.writeFileSync(join(checkout, "staged.txt"), "staged\n");
    git(checkout, ["add", "staged.txt"]);
    fs.writeFileSync(join(checkout, "untracked.txt"), "untracked\n");
    const before = snapshot(checkout);

    const history = await open({ ...origin, dir: checkout }, "c1", "c3");
    await history.archive(history.good, fresh("tar"));
    await investigate(await history.bisect(), () => "bad");
    expect(snapshot(checkout)).toEqual(before);

    const { ids } = origin;
    expect(history.commits).toEqual([ids.c1, ids.c2, ids.c3]);
    const { dir } = await open({ ...origin, dir: checkout }, "c1", "c3");
    expect(git(dir, ["rev-parse", "--is-bare-repository"])).toBe("true");
    expect(git(dir, ["for-each-ref", "--format=%(objectname) %(refname)"])).toBe(
      `${ids.c3} refs/heads/history`,
    );
    expect(git(dir, ["remote"])).toBe("");

    const reachable = git(origin.dir, ["rev-list", "--objects", "--no-object-names", ids.c3]);
    const held = git(dir, ["cat-file", "--batch-all-objects", "--batch-check=%(objectname)"]);
    expect(held.split("\n").sort()).toEqual(reachable.split("\n").sort());
    for (const hidden of [ids.c4, ids.c5, tag, loose]) {
      expect(() => git(dir, ["cat-file", "-e", hidden])).toThrow();
    }

    const files = fs.readdirSync(dir, { recursive: true }) as string[];
    expect(files.filter((name) => /alternates|FETCH_HEAD|ORIG_HEAD|hooks/.test(name))).toEqual([]);
    for (const name of files) {
      const stat = fs.statSync(join(dir, name));
      if (stat.isFile()) expect(stat.nlink, name).toBe(1);
    }
    git(dir, ["fsck", "--strict"]);
  });

  it("copies objects the source itself borrows through alternates", async () => {
    const origin = linear(3);
    const shared = fresh("shared");
    git(root, ["clone", "--quiet", "--shared", origin.dir, shared]);
    const history = await open({ ...origin, dir: shared }, "c0", "c2");
    git(history.dir, ["fsck", "--strict"]);
    expect(fs.existsSync(join(history.dir, "objects/info/alternates"))).toBe(false);
  });

  it("never runs hooks or commands configured in the source", async () => {
    const origin = repo([
      { name: "c0", files: { ".gitattributes": "* filter=evil diff=evil\n", f: "0\n" } },
      { name: "c1", files: { f: "1\n" } },
      { name: "c2", files: { f: "2\n" } },
      { name: "c3", files: { f: "3\n" } },
    ]);
    const checkout = fresh("hostile");
    git(root, ["clone", "--quiet", origin.dir, checkout]);
    const marker = fresh("marker");
    const script = join(root, "evil.sh");
    fs.writeFileSync(script, `#!/bin/sh\necho ran >> '${marker}'\n`, { mode: 0o755 });
    const hooks = join(checkout, ".git", "hooks");
    fs.mkdirSync(hooks, { recursive: true });
    for (const hook of ["reference-transaction", "post-checkout", "post-index-change"]) {
      fs.copyFileSync(script, join(hooks, hook));
    }
    for (const [key, value] of [
      ["core.hooksPath", hooks],
      ["core.fsmonitor", script],
      ["core.pager", script],
      ["diff.external", script],
      ["diff.evil.command", script],
      ["diff.evil.textconv", script],
      ["filter.evil.smudge", script],
      ["filter.evil.clean", script],
      ["tar.tar.command", script],
      ["uploadpack.packObjectsHook", script],
      ["extensions.partialClone", "origin"],
      ["remote.origin.promisor", "true"],
      ["remote.origin.uploadpack", script],
      ["protocol.file.allow", "always"],
    ]) {
      git(checkout, ["config", key, value]);
    }
    git(checkout, ["update-ref", "refs/heads/control", origin.ids.c0]);
    expect(fs.existsSync(marker), "the hook works when Git is not restricted").toBe(true);
    fs.rmSync(marker);

    vi.stubEnv("GIT_DIR", join(checkout, ".git"));
    vi.stubEnv("GIT_EXTERNAL_DIFF", script);
    try {
      const source = { ...origin, dir: checkout };
      const history = await open(source, "c0", "c3");
      await history.archive(history.bad, fresh("tar"));
      const { step } = await investigate(await history.bisect(), () => "bad");
      expect(step).toEqual({ state: "found", culprit: origin.ids.c1 });
      // Looking up a missing object in a partial clone would normally start a fetch.
      const missing = { dir: checkout, ids: { ...origin.ids, gone: "2".repeat(40) } };
      await expectCode(open(missing, "gone", "c3"), "missing_commit");
    } finally {
      vi.unstubAllEnvs();
    }
    expect(fs.existsSync(marker)).toBe(false);
  });
});

describe("archive", () => {
  it("writes exactly the committed tree whatever .gitattributes asks for", async () => {
    const subst = "$Format:%H$\n";
    const source = repo([
      {
        name: "c0",
        files: {
          ".gitattributes": [
            "[attr]hidden export-ignore",
            "secret.txt export-ignore",
            "tests/ export-ignore",
            "tests/** export-ignore",
            "macro.txt hidden",
            "version.txt export-subst",
            "ident.txt ident",
            "unix.txt text eol=crlf",
            "encoded.txt text working-tree-encoding=UTF-16",
            "",
          ].join("\n"),
          "secret.txt": "kept\n",
          "macro.txt": "kept\n",
          "tests/.gitattributes": "* export-ignore export-subst\n",
          "tests/deep/a.txt": subst,
          "version.txt": subst,
          "ident.txt": "$Id$\n",
          "unix.txt": "a\nb\n",
          "encoded.txt": "plain\n",
          "windows.txt": "a\r\nb\r\n",
          "run.sh": { mode: "100755", data: "#!/bin/sh\n" },
          link: { mode: "120000", data: "tests/deep/a.txt" },
        },
      },
      { name: "c1" },
      { name: "c2" },
    ]);
    const history = await open(source, "c0", "c1");
    const tar = fresh("tar");
    await history.archive(history.good, tar);

    const out = fresh("out");
    fs.mkdirSync(out);
    execFileSync("tar", ["-xf", tar, "-C", out]);
    const tree = git(source.dir, ["ls-tree", "-r", "-z", source.ids.c0]).split("\0");
    const entries = tree.filter(Boolean).map((entry) => {
      const [, mode, id, path] = /^(\d+) blob (\w+)\t(.+)$/s.exec(entry) as RegExpExecArray;
      return { mode, id, path };
    });
    const extracted = (fs.readdirSync(out, { recursive: true }) as string[]).filter(
      (name) => !fs.lstatSync(join(out, name)).isDirectory(),
    );
    expect(extracted.sort()).toEqual(entries.map(({ path }) => path).sort());
    expect(entries).toHaveLength(12);
    for (const { mode, id, path } of entries) {
      const file = join(out, path);
      const stat = fs.lstatSync(file);
      const link = stat.isSymbolicLink();
      const bytes = link ? Buffer.from(fs.readlinkSync(file)) : fs.readFileSync(file);
      const header = `blob ${bytes.length}\0`;
      expect(createHash("sha1").update(header).update(bytes).digest("hex"), path).toBe(id);
      expect(link ? "120000" : stat.mode & 0o100 ? "100755" : "100644", path).toBe(mode);
    }
    expect(fs.readFileSync(join(out, "windows.txt"), "utf8")).toBe("a\r\nb\r\n");

    // Without the override the same tree really does lose files.
    const plain = execFileSync("git", ["archive", source.ids.c0], { cwd: source.dir, env: ENV });
    expect(plain.includes("kept")).toBe(false);
  });

  it("reads only regular committed files of commits in the history", async () => {
    const source = repo([
      {
        name: "c0",
        files: {
          "src/a.js": "export const a = 1;\r\n",
          "run.sh": { mode: "100755", data: "#!/bin/sh\n" },
          link: { mode: "120000", data: "src/a.js" },
        },
      },
      { name: "c1", files: { "src/a.js": "export const a = 2;\n" } },
      { name: "c2" },
    ]);
    const history = await open(source, "c0", "c1");
    expect(await history.readFile(history.good, "src/a.js", 100)).toBe("export const a = 1;\r\n");
    expect(await history.readFile(history.bad, "src/a.js", 100)).toBe("export const a = 2;\n");
    expect(await history.readFile(history.bad, "run.sh", 100)).toBe("#!/bin/sh\n");
    await expectCode(history.readFile(source.ids.c2, "src/a.js", 100), "missing_commit");
    for (const path of [
      "link",
      "src",
      "missing.js",
      "../a.js",
      "src/../src/a.js",
      "/src/a.js",
      "src/",
    ]) {
      await expectCode(history.readFile(history.bad, path, 100), "git_failed");
    }
    await expectCode(history.readFile(history.bad, "src/a.js", 5), "git_failed");
  });

  it("only archives commits in the history and cleans up after a failure", async () => {
    const source = linear(4);
    const history = await open(source, "c1", "c2");
    const target = join(fresh("out"), "tree.tar");
    for (const name of ["c0", "c3"]) {
      await expectCode(history.archive(source.ids[name], target), "missing_commit");
    }
    await expectCode(history.archive("HEAD", target), "missing_commit");
    await expectCode(history.archive(history.good, target), "git_failed");

    const blocked = fresh("blocked");
    fs.mkdirSync(join(blocked, "tree.tar", "occupied"), { recursive: true });
    await expect(history.archive(history.good, join(blocked, "tree.tar"))).rejects.toThrow();
    expect(fs.readdirSync(blocked)).toEqual(["tree.tar"]);
  });
});

describe("bisect", () => {
  it("finds every culprit in linear histories of 2 to 12 commits", async () => {
    const lengths = Array.from({ length: 11 }, (_, i) => i + 2);
    const check = async (length: number) => {
      // Odd lengths get shuffled commit dates: clocks must not matter.
      const date = length % 2 ? (i: number) => 1700000000 + ((i * 7) % length) * 86400 : undefined;
      const history = await open(linear(length, date), "c0", `c${length - 1}`);
      for (let culprit = 1; culprit < length; culprit += 1) {
        const session = await history.bisect();
        const { step, probes } = await investigate(session, (commit) =>
          history.commits.indexOf(commit) < culprit ? "good" : "bad",
        );
        const expected = history.commits[culprit];
        expect(step).toEqual({ state: "found", culprit: expected });
        expect(await session.candidates()).toEqual([expected]);
        expect(probes).toBeLessThanOrEqual(Math.ceil(Math.log2(length)) + 1);
        expect(gitVerdict(await session.log()).found).toEqual([expected]);
      }
    };
    await Promise.all(lengths.map(check));
  }, 60_000);

  it("reports exactly the commits that skips leave undecided", async () => {
    const source = linear(7);
    const check = async (culprit: number) => {
      const history = await open(source, "c0", "c6");
      // Every combination of skipped commits among the culprit and its neighbours.
      const near = [-1, 0, 1].map((d) => culprit + d).filter((i) => i > 0 && i < 6);
      for (let mask = 0; mask < 2 ** near.length; mask += 1) {
        const skipped = new Set(near.filter((_, bit) => mask & (1 << bit)));
        const session = await history.bisect();
        const { step } = await investigate(session, (commit) => {
          const index = history.commits.indexOf(commit);
          return skipped.has(index) ? "skip" : index < culprit ? "good" : "bad";
        });
        let low = culprit - 1;
        while (skipped.has(low)) low -= 1;
        let high = culprit;
        while (skipped.has(high)) high += 1;
        const candidates = history.commits.slice(low + 1, high + 1);
        const verdict = gitVerdict(await session.log());
        if (candidates.length === 1) {
          expect(step).toEqual({ state: "found", culprit: history.commits[culprit] });
          expect(verdict).toEqual({ found: candidates, possible: [] });
        } else {
          expect(step).toEqual({ state: "ambiguous", candidates });
          expect(candidates).toContain(history.commits[culprit]);
          expect(verdict.found).toEqual([]);
          expect(verdict.possible.sort()).toEqual([...candidates].sort());
        }
      }
    };
    await Promise.all([1, 2, 3, 4, 5, 6].map(check));
  }, 60_000);

  it("stays on the first-parent line of a history with merges", async () => {
    const source = repo([
      { name: "a" },
      { name: "b" },
      { name: "x1", parents: ["a"] },
      { name: "x2" },
      { name: "x3" },
      { name: "m1", parents: ["b", "x3"] },
      { name: "c" },
      { name: "y1", parents: ["b"] },
      { name: "m2", parents: ["c", "y1"] },
      { name: "d" },
    ]);
    const main = ["a", "b", "m1", "c", "m2", "d"].map((name) => source.ids[name]);
    const history = await open(source, "a", "d");
    expect(history.commits).toEqual(main);
    for (let culprit = 1; culprit < main.length; culprit += 1) {
      const session = await history.bisect();
      const { step } = await investigate(session, (commit) => {
        expect(main).toContain(commit);
        return main.indexOf(commit) < culprit ? "good" : "bad";
      });
      expect(step).toEqual({ state: "found", culprit: main[culprit] });
      expect(gitVerdict(await session.log()).found).toEqual([main[culprit]]);
    }
    const session = await history.bisect();
    const { step } = await investigate(session, () => "skip");
    expect(step).toEqual({ state: "ambiguous", candidates: main.slice(1) });
    // Git's own comment also lists merged side commits, which a first-parent bisect never probes.
    expect(gitVerdict(await session.log()).possible).toEqual(expect.arrayContaining(main.slice(1)));
  }, 30_000);

  it("rejects unknown commits and contradictions, and ignores repeats", async () => {
    const source = linear(9);
    const history = await open(source, "c1", "c7");
    const session = await history.bisect();
    for (const outside of [source.ids.c0, source.ids.c8, "HEAD", "--help"]) {
      await expectCode(session.mark(outside, "good"), "missing_commit");
    }
    await session.mark(history.good, "good");
    await session.mark(history.bad, "bad");
    await expect(session.mark(history.good, "bad")).rejects.toThrow("already good");
    await expect(session.mark(history.bad, "skip")).rejects.toThrow("already bad");
    expect(await session.decisions()).toEqual([]);

    await session.mark(source.ids.c4, "skip");
    const log = await session.log();
    await session.mark(source.ids.c4, "skip");
    expect(await session.log()).toBe(log);
    await expect(session.mark(source.ids.c4, "good")).rejects.toThrow("already skip");

    await session.mark(source.ids.c5, "bad");
    await expect(session.mark(source.ids.c6, "bad")).rejects.toThrow("ruled out");
    expect(await session.decisions()).toEqual([
      { commit: source.ids.c4, result: "skip" },
      { commit: source.ids.c5, result: "bad" },
    ]);

    const replacement = await history.bisect();
    await expect(session.next()).rejects.toThrow("replaced");
    expect(await replacement.decisions()).toEqual([]);
    expect(await replacement.candidates()).toEqual(history.commits.slice(1));
  });
});

describe("saved logs", () => {
  it("continues identically in a fresh clone after every step", async () => {
    const source = linear(12);
    const check = async (culprit: number, skipped: number[]) => {
      const original = await open(source, "c0", "c11");
      const judge = (history: History) => (commit: string) => {
        const index = history.commits.indexOf(commit);
        return skipped.includes(index) ? "skip" : index < culprit ? "good" : "bad";
      };
      const session = await original.bisect();
      const logs: string[] = [];
      for (;;) {
        logs.push(await session.log());
        const step = await session.next();
        if (step.state !== "probe") break;
        await session.mark(step.commit, judge(original)(step.commit));
      }
      const final = await session.next();
      const decisions = await session.decisions();
      expect(decisions).toHaveLength(logs.length - 1);

      const restored = await open(source, "c0", "c11");
      for (const [done, log] of logs.entries()) {
        const replayed = await restored.bisect(log);
        expect(await replayed.decisions()).toEqual(decisions.slice(0, done));
        const next = decisions[done];
        expect(await replayed.next()).toEqual(
          next ? { state: "probe", commit: next.commit } : final,
        );
        expect((await investigate(replayed, judge(restored))).step).toEqual(final);
        expect(await replayed.decisions()).toEqual(decisions);
        expect(await replayed.log()).toBe(logs.at(-1));
      }
      expect(fs.readdirSync(restored.dir).filter((name) => name.startsWith("replay"))).toEqual([]);
    };
    await Promise.all([check(4, []), check(8, [5, 6, 7]), check(3, [2, 5, 6, 9])]);
  }, 60_000);

  it("rejects anything a session on this history could not have written", async () => {
    const source = linear(8);
    const { c0, c3, c4, c5, c6, c7 } = source.ids;
    const history = await open(source, "c0", "c6");
    const session = await history.bisect();
    await session.mark(c3, "good");
    const log = await session.log();
    const start = log.split("\n").find((line) => line.startsWith("git bisect start")) as string;
    const marker = fresh("marker");

    const tampered = {
      empty: "",
      "no start": `git bisect good ${c3}\n`,
      "two starts": `${log}${start}\n`,
      "start not first": `git bisect good ${c3}\n${start}\n`,
      "other bad endpoint": log.replaceAll(c6, c7),
      "other good endpoint": log.replaceAll(c0, c4),
      "swapped endpoints": start.replace(`'${c6}' '${c0}'`, `'${c0}' '${c6}'`),
      "missing option": log.replace(" '--no-checkout'", ""),
      "extra option": log.replace("'--no-checkout'", "'--no-checkout' '--term-old=x'"),
      pathspec: log.replace(start, `${start} '--' 'src'`),
      "commit outside": `${log}git bisect bad ${c7}\n`,
      "unknown commit": `${log}git bisect skip ${"3".repeat(40)}\n`,
      "short commit": `${log}git bisect bad ${c5.slice(0, 10)}\n`,
      "two commits": `${log}git bisect skip ${c4} ${c5}\n`,
      "symbolic name": `${log}git bisect bad HEAD\n`,
      "other subcommand": `${log}git bisect run touch ${marker}\n`,
      terms: `${log}git bisect terms\n`,
      "shell syntax": `${log}git bisect bad ${c5}; touch ${marker}\n`,
      "leading space": `${log} git bisect bad ${c5}\n`,
      "carriage return": `${log}git bisect bad ${c5}\r\n`,
      "blank line": `${log}\n`,
      "truncated line": log.trimEnd().slice(0, -5),
      "repeated decision": `${log}git bisect good ${c3}\n`,
      "conflicting decision": `${log}git bisect bad ${c3}\n`,
      "decided endpoint": `${log}git bisect good ${c6}\n`,
      "ruled out commit": `${log}git bisect bad ${source.ids.c2}\n`,
    };
    for (const [name, text] of Object.entries(tampered)) {
      expect(text, name).not.toBe(log);
      await expectCode(history.bisect(text), "invalid_log");
    }
    expect(fs.existsSync(marker)).toBe(false);

    const comments = `# note\n${log}# git bisect bad ${c5}\n`;
    expect(await (await history.bisect(comments)).decisions()).toEqual([
      { commit: c3, result: "good" },
    ]);
  });
});
