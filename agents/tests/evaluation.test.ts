import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { caseFilesDir, loadCase, loadCases } from "../src/evaluation/cases.js";
import {
  type FrozenPredictions,
  freezePredictions,
  type Prediction,
  readFrozen,
} from "../src/evaluation/freeze.js";
import { type Label, loadLabels } from "../src/evaluation/labels.js";
import { score } from "../src/evaluation/score.js";
import { projectTiming } from "../src/evaluation/timing.js";

const sha = (char: string) => char.repeat(40);
const GOOD = sha("a");
const BAD = sha("b");
const ANSWER = sha("c");
const OTHER = sha("d");
const EXECUTION = sha("e");

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "evaluation-test-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const write = (path: string, value: unknown): string => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
  return file;
};

const manifest = (caseId: string, extra: object = {}) => ({
  schemaVersion: 1,
  caseId,
  repository: "sample",
  good: GOOD,
  bad: BAD,
  runtime: "node22",
  build: ["npm", "ci"],
  repro: ["node", "/case/repro.js"],
  suite: ["npm", "test"],
  failureSignature: "boom",
  timeoutMs: 1000,
  ...extra,
});

const prediction = (caseId: string, extra: Partial<Prediction> = {}): Prediction => ({
  schemaVersion: 1,
  runId: "run-1",
  caseId,
  good: GOOD,
  bad: BAD,
  verdict: "identified",
  culprit: ANSWER,
  parent: GOOD,
  candidates: [],
  probes: [],
  durationMs: 100,
  evidenceRefs: [],
  repair: null,
  costMicros: 10,
  demo: false,
  ...extra,
});

const label = (caseId: string, introducedBy = ANSWER): Label => ({
  caseId,
  introducedBy,
  evidence: "Reproduced the transition from its parent",
});

const freeze = (predictions: Prediction[], file = join(root, "frozen.json")) => {
  freezePredictions(file, { runId: "run-1", executionSha: EXECUTION, predictions });
  return file;
};
const frozenOf = (...predictions: Prediction[]) => readFrozen(freeze(predictions));

describe("cases", () => {
  const casesDir = () => join(root, "cases");

  it("loads manifests in sorted order, ignoring README.md and case directories", () => {
    for (const name of ["two", "one"]) write(`cases/${name}.json`, manifest(name));
    write("cases/README.md", "docs");
    write("cases/one/repro.js", "");
    expect(loadCases(casesDir()).map(({ caseId }) => caseId)).toEqual(["one", "two"]);
    expect(loadCase(casesDir(), "two")).toEqual(manifest("two"));
  });

  it.each([
    ["an answer key", { introducedBy: ANSWER }, /introducedBy/],
    ["a mismatched caseId", { caseId: "other" }, /caseId is other/],
    ["good equal to bad", { bad: GOOD }, /same commit/],
  ])("rejects %s and names the file", (_name, extra, message) => {
    write("cases/fine.json", manifest("fine"));
    write("cases/one.json", manifest("one", extra));
    expect(() => loadCase(casesDir(), "one")).toThrow(message);
    expect(() => loadCases(casesDir())).toThrow(/one\.json/);
  });

  it("rejects malformed JSON and unexpected files", () => {
    write("cases/one.json", "{");
    expect(() => loadCases(casesDir())).toThrow(/one\.json/);
    rmSync(join(casesDir(), "one.json"));
    write("cases/labels.txt", "x");
    expect(() => loadCases(casesDir())).toThrow(/labels\.txt/);
  });

  it("rejects traversal and missing cases", () => {
    write("outside.json", manifest("outside"));
    mkdirSync(casesDir());
    expect(() => loadCase(casesDir(), "../outside")).toThrow(/Invalid case/);
    expect(() => caseFilesDir(casesDir(), "..")).toThrow();
    expect(() => loadCase(casesDir(), "missing")).toThrow(/missing\.json/);
  });

  it("rejects symlinked manifests, case directories and roots", () => {
    const outside = write("outside.json", manifest("one"));
    mkdirSync(casesDir());
    symlinkSync(outside, join(casesDir(), "one.json"));
    expect(() => loadCase(casesDir(), "one")).toThrow(/not a regular file/);
    expect(() => loadCases(casesDir())).toThrow(/one\.json/);
    symlinkSync(root, join(casesDir(), "two"));
    expect(() => caseFilesDir(casesDir(), "two")).toThrow(/Not a real directory/);
    symlinkSync(casesDir(), join(root, "link"));
    expect(() => loadCases(join(root, "link"))).toThrow(/Not a real directory/);
  });

  it("returns the case files directory only when it exists", () => {
    write("cases/one/repro.js", "");
    write("cases/two", "a file");
    expect(caseFilesDir(casesDir(), "one")).toBe(join(casesDir(), "one"));
    expect(caseFilesDir(casesDir(), "none")).toBeUndefined();
    expect(() => caseFilesDir(casesDir(), "two")).toThrow(/Not a real directory/);
  });
});

describe("freeze", () => {
  it("round-trips predictions with a digest and UTC timestamp, immutably", () => {
    const patch = { test: "1".repeat(64), implementation: "2".repeat(64) };
    const predictions = [prediction("one", { patch, repair: "unverified" }), prediction("two")];
    const frozen = frozenOf(...predictions);
    expect(frozen).toMatchObject({ runId: "run-1", executionSha: EXECUTION, predictions });
    expect(frozen.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(frozen.frozenAt).toMatch(/Z$/);
    expect(() => {
      (frozen.predictions[0] as Prediction).culprit = OTHER;
    }).toThrow(TypeError);
    expect(readdirSync(root)).toEqual(["frozen.json"]);
  });

  it("refuses to overwrite and leaves the original and no temp file", () => {
    const file = freeze([prediction("one")]);
    const before = readFileSync(file, "utf8");
    expect(() => freeze([prediction("two")])).toThrow(/EEXIST/);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(readdirSync(root)).toEqual(["frozen.json"]);
  });

  it("rejects duplicates, mismatched runs and unknown fields without writing", () => {
    expect(() => freeze([prediction("one"), prediction("one")])).toThrow(/Duplicate prediction/);
    expect(() => freeze([prediction("one", { runId: "run-2" })])).toThrow(/belongs to run run-2/);
    expect(() => freeze([{ ...prediction("one"), extra: 1 } as Prediction])).toThrow(/extra/);
    expect(readdirSync(root)).toEqual([]);
  });

  it("detects tampering but tolerates key order and formatting", () => {
    const file = freeze([prediction("one")]);
    const text = readFileSync(file, "utf8");
    const { sha256, payload } = JSON.parse(text);
    const reordered = Object.fromEntries(Object.entries(payload).reverse());
    expect(readFrozen(write("same.json", { payload: reordered, sha256 })).sha256).toBe(sha256);

    const changes = [
      { ...payload, predictions: [prediction("one", { culprit: OTHER })] },
      { ...payload, frozenAt: "2020-01-01T00:00:00.000Z" },
      { ...payload, executionSha: ` ${EXECUTION}` },
    ];
    for (const changed of changes) {
      expect(() => readFrozen(write("bad.json", { sha256, payload: changed }))).toThrow(/mismatch/);
    }
    expect(() => readFrozen(write("bad.json", { payload }))).toThrow();
  });
});

describe("labels", () => {
  const key = { schemaVersion: 1, labels: [label("one")] };
  const load = (file: string, roots = [join(root, "cases"), join(root, "reports")]) =>
    loadLabels(file, {
      frozen: frozenOfOnce(),
      forbiddenRoots: roots,
    });
  const frozenOfOnce = () => {
    const file = join(root, "frozen.json");
    return readFrozen(existsSync(file) ? file : freeze([prediction("one")]));
  };

  it("loads a private key, including beside a root with a similar name", () => {
    mkdirSync(join(root, "cases"));
    expect(load(write("private/key.json", key))).toEqual(key.labels);
    expect(load(write("cases-private/key.json", key))).toEqual(key.labels);
  });

  it("refuses a key inside a forbidden root, directly or through any symlink", () => {
    const inside = write("cases/deep/key.json", key);
    const outside = write("private/key.json", key);
    expect(() => load(inside)).toThrow(/agent-visible/);

    symlinkSync(inside, join(root, "private/link.json"));
    expect(() => load(join(root, "private/link.json"))).toThrow(/agent-visible/);
    symlinkSync(outside, join(root, "cases/link.json"));
    expect(() => load(join(root, "cases/link.json"))).toThrow(/agent-visible/);
    symlinkSync(join(root, "private"), join(root, "visible"));
    expect(() => load(outside, [join(root, "visible")])).toThrow(/agent-visible/);
  });

  it("refuses to open the key without verified predictions or forbidden roots", () => {
    const file = write("private/key.json", key);
    expect(() => load(file, [])).toThrow(/forbiddenRoots/);
    const forged = { ...frozenOfOnce() } as FrozenPredictions;
    expect(() => loadLabels(file, { frozen: forged, forbiddenRoots: [root] })).toThrow(
      /readFrozen/,
    );
  });

  it.each([
    ["duplicate labels", [label("one"), label("one")]],
    ["a short SHA", [label("one", "abc1234")]],
    ["missing evidence", [{ ...label("one"), evidence: " " }]],
    ["unknown fields", [{ ...label("one"), fix: OTHER }]],
  ])("rejects %s", (_name, labels) => {
    expect(() => load(write("private/key.json", { schemaVersion: 1, labels }))).toThrow();
  });
});

describe("score", () => {
  it("scores a mixed run by hand-computed numbers", () => {
    const none = { culprit: null, parent: null };
    const frozen = frozenOf(
      prediction("exact-1", { repair: "ready_for_review", durationMs: 1000 }),
      prediction("exact-2", { repair: "needs_work", durationMs: 2000, costMicros: 20 }),
      prediction("wrong", { culprit: OTHER, repair: "unverified" }),
      prediction("no-culprit", { ...none, candidates: [ANSWER], repair: "not_attempted" }),
      prediction("amb-in", { ...none, verdict: "ambiguous", candidates: [OTHER, ANSWER] }),
      prediction("amb-out", { ...none, verdict: "ambiguous", candidates: [OTHER] }),
      prediction("flaky", { ...none, verdict: "flaky", costMicros: null }),
      prediction("invalid", { ...none, verdict: "invalid" }),
      prediction("untestable", { ...none, verdict: "untestable" }),
      prediction("unlabeled", { repair: "ready_for_review", durationMs: 500 }),
      prediction("demo", { demo: true, repair: "ready_for_review", durationMs: 7, costMicros: 3 }),
    );
    const labeled = frozen.predictions.filter(({ caseId }) => caseId !== "unlabeled");
    const result = score(
      frozen,
      labeled.map(({ caseId }) => label(caseId)),
    );

    expect(result.headline).toEqual({
      totalCases: 10,
      labeledCases: 9,
      unlabeledCaseIds: ["unlabeled"],
      outcomes: {
        exact: 2,
        wrong: 2,
        ambiguous_with_answer: 1,
        ambiguous_without_answer: 1,
        flaky: 1,
        invalid: 1,
        untestable: 1,
      },
      exactAccuracy: { numerator: 2, denominator: 9 },
      verifiedRepairs: { numerator: 2, denominator: 4 },
      // 1000 + 2000 + 500 + 7 cases at 100
      elapsedMs: 4200,
      costMicros: null,
      // 20 + 8 cases at 10
      knownCostMicros: 100,
      unknownCostCases: 1,
    });
    expect(result.demo).toMatchObject({
      totalCases: 1,
      exactAccuracy: { numerator: 1, denominator: 1 },
      verifiedRepairs: { numerator: 1, denominator: 1 },
      elapsedMs: 7,
      costMicros: 3,
    });
    expect(result.cases).toHaveLength(11);
    expect(result.cases.find(({ caseId }) => caseId === "no-culprit")).toEqual({
      caseId: "no-culprit",
      demo: false,
      verdict: "identified",
      outcome: "wrong",
      culprit: null,
      introducedBy: ANSWER,
      repair: "not_attempted",
      durationMs: 100,
      costMicros: 10,
    });
    expect(result.cases.find(({ caseId }) => caseId === "unlabeled")?.outcome).toBeNull();
    expect(result.predictionsSha256).toBe(frozen.sha256);
  });

  it("uses null rates for empty denominators and a full total when all costs are known", () => {
    const { headline, demo } = score(frozenOf(prediction("one")), []);
    expect(headline).toMatchObject({ exactAccuracy: null, verifiedRepairs: null, costMicros: 10 });
    expect(demo).toMatchObject({ totalCases: 0, exactAccuracy: null, verifiedRepairs: null });
  });

  it("rejects labels that cannot be matched or compared", () => {
    const frozen = frozenOf(prediction("one"));
    expect(() => score(frozen, [label("two")])).toThrow(/two has no prediction/);
    expect(() => score(frozen, [label("one"), label("one")])).toThrow(/Duplicate label/);
    expect(() => score(frozen, [label("one", ANSWER.slice(0, 7))])).toThrow();
    expect(() => score(frozen, [label("one", ANSWER.toUpperCase())])).toThrow();
    expect(() => score(frozen, [label("one", GOOD)])).toThrow(/known-good/);
  });

  it("accepts only the value returned by readFrozen", () => {
    const copy = structuredClone(frozenOf(prediction("one")));
    expect(() => score(copy, [])).toThrow(/readFrozen/);
  });
});

describe("timing", () => {
  const minute = 60_000;

  it("projects from the fastest sample and keeps reserve out of the threshold", () => {
    const result = projectTiming([
      { caseId: "one", samplesMs: [300 * minute, 250 * minute, 400 * minute], reserve: false },
      { caseId: "two", samplesMs: [100 * minute], reserve: false },
      { caseId: "spare", samplesMs: [90 * minute], reserve: true },
    ]);
    expect(result).toMatchObject({
      projectedMinutes: 350,
      reserveMinutes: 90,
      meetsThreshold: false,
      shortfallMinutes: 70,
    });
    expect(result.cases[0]).toEqual({
      caseId: "one",
      reserve: false,
      projectedMinutes: 250,
      observedMinMs: 250 * minute,
      observedMaxMs: 400 * minute,
    });
  });

  it("meets the threshold at exactly 420 minutes, not one millisecond less", () => {
    const at = (ms: number) => projectTiming([{ caseId: "one", samplesMs: [ms], reserve: false }]);
    expect(at(420 * minute)).toMatchObject({ meetsThreshold: true, shortfallMinutes: 0 });
    expect(at(420 * minute - 1).meetsThreshold).toBe(false);
    expect(projectTiming([])).toMatchObject({ meetsThreshold: false, shortfallMinutes: 420 });
  });

  it("rejects empty, non-positive and non-finite samples and duplicate cases", () => {
    for (const samplesMs of [[], [0], [-1], [Number.NaN], [Number.POSITIVE_INFINITY]]) {
      expect(() => projectTiming([{ caseId: "one", samplesMs, reserve: false }])).toThrow();
    }
    const one = { caseId: "one", samplesMs: [1], reserve: false };
    expect(() => projectTiming([one, one])).toThrow(/Duplicate case/);
  });
});

describe("isolation", () => {
  const forbiddenImports = (dir: string): string[] => {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.[cm]?[jt]sx?$/.test(name))
      .flatMap((name) => {
        const file = join(dir, name);
        const imports = readFileSync(file, "utf8").matchAll(
          /\b(?:from|import|require)\s*\(?\s*["'`]([^"'`]+)["'`]/g,
        );
        return [...imports]
          .map((match) => resolve(dirname(file), match[1] as string))
          .filter((path) => /[\\/]evaluation[\\/](?:labels|score)(?:\.[cm]?[jt]s)?$/.test(path))
          .map((path) => `${name} -> ${path}`);
      });
  };

  it("detects static, re-exported, side-effect and dynamic imports", () => {
    write("bisector/a.ts", 'import { score } from "../evaluation/score.js";');
    write("bisector/deep/b.ts", 'export * from "../../evaluation/labels.js";');
    write("bisector/c.ts", 'await import("../evaluation/labels.js");');
    write("bisector/d.ts", 'import "../evaluation/score.js";');
    write("bisector/ok.ts", 'import { loadCase } from "../evaluation/cases.js";');
    expect(forbiddenImports(join(root, "bisector"))).toHaveLength(4);
  });

  it.each(["investigator", "bisector"])("%s never imports labels or score", (name) => {
    const src = join(dirname(fileURLToPath(import.meta.url)), "../src");
    expect(forbiddenImports(join(src, name))).toEqual([]);
  });
});
