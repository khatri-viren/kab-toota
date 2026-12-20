import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import { type PatchProposal, VerificationResult } from "../../contracts/index.js";
import { parseRepair, type RepairInput } from "../src/fixer/index.js";
import {
  FEEDBACK,
  type GateOutcome,
  type GateRequest,
  outcomeSchema,
  patchDigest,
  type StepName,
  type StepOutcome,
  type StepRequest,
  VerifierError,
  type VerifyInput,
  verifyPatch,
} from "../src/verifier/index.js";

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const sourceText = "export function add(a, b) {\n  return a - b;\n}\n";
const testText =
  'import { expect, it } from "vitest";\nimport { add } from "../src/add.js";\n\nit("adds", () => {\n  expect(add(1, 1)).toBe(0);\n});\n';
const fixedSource = "export function add(a, b) {\n  return a + b;\n}\n";
const fixedTest = testText.replace("toBe(0)", "toBe(2)");
const approved = { source: "src/add.js", test: "tests/add.test.js" };
const candidate = "4".repeat(40);

function repair(attempt: 1 | 2 = 1) {
  const repairInput: RepairInput = {
    investigation: synthetic("run-1").InvestigationResult,
    failureSignature: "REPRO_ADD_UNCHANGED",
    attempt,
    feedback: attempt === 2 ? "Preserve existing behavior." : null,
    source: { path: approved.source, content: sourceText },
    test: { path: approved.test, content: testText },
  };
  const edits = {
    source: [{ find: sourceText, replace: fixedSource }],
    test: [{ find: testText, replace: fixedTest }],
  };
  return parseRepair(repairInput, JSON.stringify(edits));
}

function input(over: Partial<VerifyInput> = {}): VerifyInput {
  const { proposal, artifacts } = repair();
  return {
    proposal,
    investigation: synthetic("run-1").InvestigationResult,
    artifacts,
    approved,
    project: "kab-toota-sample",
    synthetic: false,
    expectedCandidate: candidate,
    deadlineMs: Date.now() + 60_000,
    ...over,
  };
}

/** A proposal whose hashes and refs honestly describe arbitrary (possibly hostile) diffs. */
function custom(testDiff: string, implDiff: string) {
  const base = repair().proposal as Extract<PatchProposal, { status: "proposed" }>;
  const t = sha256(testDiff);
  const i = sha256(implDiff);
  const test = { ref: `test-a1-${t.slice(0, 16)}`, sha256: t };
  const implementation = { ref: `impl-a1-${i.slice(0, 16)}`, sha256: i };
  return input({
    proposal: { ...base, test, implementation },
    artifacts: { [test.ref]: testDiff, [implementation.ref]: implDiff },
  });
}

type Script = Partial<Record<StepName, Partial<StepOutcome> | ((r: StepRequest) => unknown)>>;

function harness(script: Script = {}, gateOutcome?: (r: GateRequest) => unknown) {
  const steps: StepRequest[] = [];
  const gates: GateRequest[] = [];
  const callbacks = {
    execute: async (request: StepRequest) => {
      steps.push(request);
      const entry = script[request.step];
      if (typeof entry === "function") return entry(request) as StepOutcome;
      const failed = request.step === "red";
      return {
        status: failed ? "failed" : "passed",
        ...(failed ? { kind: "expected" } : {}),
        diffSha256: [...request.diffSha256],
        evidenceRefs: [`ev-${request.step}`],
        ...entry,
      } as StepOutcome;
    },
    gate: async (request: GateRequest) => {
      gates.push(request);
      if (gateOutcome) return gateOutcome(request) as GateOutcome;
      return {
        status: "pass",
        project: request.project,
        analysisId: "analysis-1",
        base: request.base,
        candidate,
        patchDigest: request.patchDigest,
        evidenceRefs: ["scan-1"],
      } as GateOutcome;
    },
  };
  return { callbacks, steps, gates };
}

const fixedFeedback = new Set<string>(Object.values(FEEDBACK));

describe("verifyPatch", () => {
  it("certifies only after baseline, red, green, repro, suite and a matching gate", async () => {
    const h = harness();
    const result = await verifyPatch(input(), h.callbacks);
    expect(result).toMatchObject({
      decision: "ready_for_review",
      baseline: "pass",
      before: "fail",
      after: "pass",
      repro: "pass",
      suite: "pass",
      feedback: null,
      scan: {
        project: "kab-toota-sample",
        analysisId: "analysis-1",
        base: "3".repeat(40),
        candidate,
        gate: "pass",
      },
    });
    expect(VerificationResult.safeParse(result).success).toBe(true);
    expect(h.steps.map((s) => [s.step, s.operation, s.diffs.length])).toEqual([
      ["baseline", "suite", 0],
      ["red", "test", 1],
      ["green", "test", 2],
      ["repro", "repro", 2],
      ["suite", "suite", 2],
    ]);
    const { artifacts, proposal } = repair();
    const p = proposal as Extract<PatchProposal, { status: "proposed" }>;
    expect(h.steps[1].diffs[0]).toBe(artifacts[p.test.ref]);
    expect(h.steps[2].diffs).toEqual([artifacts[p.test.ref], artifacts[p.implementation.ref]]);
    expect(h.steps[2].diffs[0]).toBe(h.steps[1].diffs[0]);
    expect(h.steps.every((s) => s.base === "3".repeat(40) && s.testPath === approved.test)).toBe(
      true,
    );
    expect(h.gates).toEqual([
      { project: "kab-toota-sample", base: "3".repeat(40), patchDigest: patchDigest(p) },
    ]);
    expect(result.evidenceRefs).toEqual([
      p.test.ref,
      p.implementation.ref,
      "ev-baseline",
      "ev-red",
      "ev-green",
      "ev-repro",
      "ev-suite",
      "scan-1",
    ]);
    expect(JSON.stringify(result)).not.toContain("return a");
  });

  it("exports the documented patch digest", () => {
    const p = repair().proposal as Extract<PatchProposal, { status: "proposed" }>;
    expect(patchDigest(p)).toBe(
      sha256(JSON.stringify([p.base, p.test.sha256, p.implementation.sha256])),
    );
  });

  it("verifies a second attempt with its own identity", async () => {
    const { proposal, artifacts } = repair(2);
    const result = await verifyPatch(input({ proposal, artifacts }), harness().callbacks);
    expect(result).toMatchObject({ attempt: 2, decision: "ready_for_review" });
  });

  it.each([true, undefined, "false", 0, null] as unknown[])(
    "never certifies when synthetic is %s, and skips the gate",
    async (flag) => {
      const h = harness();
      const result = await verifyPatch(input({ synthetic: flag as boolean }), h.callbacks);
      expect(result).toMatchObject({ decision: "unverified", suite: "pass", scan: null });
      expect(h.gates).toEqual([]);
    },
  );

  it("does nothing for a failed proposal", async () => {
    const failed = {
      ...repair().proposal,
      status: "failed",
      reason: "invalid_proposal",
      test: undefined,
      implementation: undefined,
    };
    const h = harness();
    const result = await verifyPatch(
      input({ proposal: JSON.parse(JSON.stringify(failed)) }),
      h.callbacks,
    );
    expect(result).toMatchObject({ decision: "not_attempted", baseline: "not_run", scan: null });
    expect(h.steps).toEqual([]);
  });

  it("throws only for a malformed proposal or callbacks", async () => {
    const h = harness();
    await expect(verifyPatch(input({ proposal: {} as never }), h.callbacks)).rejects.toThrow(
      VerifierError,
    );
    await expect(verifyPatch(input(), { execute: h.callbacks.execute } as never)).rejects.toThrow(
      VerifierError,
    );
    expect(h.steps).toEqual([]);
  });
});

describe("identity and artifact rechecks", () => {
  const inv = synthetic("run-1").InvestigationResult;
  const proposed = repair().proposal as Extract<PatchProposal, { status: "proposed" }>;
  const artifacts = repair().artifacts;
  const swapped = { [proposed.test.ref]: artifacts[proposed.implementation.ref] };

  const cases: Array<[string, () => Partial<VerifyInput>]> = [
    ["a different known-bad base", () => ({ proposal: { ...proposed, base: "5".repeat(40) } })],
    ["a different run", () => ({ investigation: { ...inv, runId: "run-2" } })],
    ["a different case", () => ({ investigation: { ...inv, caseId: "other" } })],
    ["an unconfirmed boundary", () => ({ investigation: { ...inv, verdict: "ambiguous" } })],
    ["a malformed investigation", () => ({ investigation: { ...inv, extra: 1 } as never })],
    ["a swapped artifact", () => ({ artifacts: { ...artifacts, ...swapped } })],
    [
      "a missing artifact",
      () => ({ artifacts: { [proposed.test.ref]: artifacts[proposed.test.ref] } }),
    ],
    ["an inherited artifact ref", () => ({ artifacts: Object.create(artifacts) })],
    [
      "a tampered artifact",
      () => ({
        artifacts: { ...artifacts, [proposed.test.ref]: `${artifacts[proposed.test.ref]}+x\n` },
      }),
    ],
    [
      "a forged ref",
      () => ({
        proposal: { ...proposed, test: { ...proposed.test, ref: "test-a1-0000000000000000" } },
      }),
    ],
    ["a wrong-attempt ref", () => ({ proposal: { ...proposed, attempt: 2 } })],
    [
      "a valid source path that differs from the implementation diff",
      () => ({ approved: { source: "tests/add.js", test: approved.test } }),
    ],
    [
      "a valid test path that differs from the test diff",
      () => ({ approved: { source: approved.source, test: "src/add.test.js" } }),
    ],
    ["a traversal path", () => ({ approved: { source: "src/../add.js", test: approved.test } })],
    ["an absolute path", () => ({ approved: { source: "/src/add.js", test: approved.test } })],
    ["a CI path", () => ({ approved: { source: ".github/add.js", test: approved.test } })],
    [
      "a node_modules path",
      () => ({ approved: { source: "src/node_modules/a.js", test: approved.test } }),
    ],
    ["a non-code path", () => ({ approved: { source: "src/add.json", test: approved.test } })],
    [
      "a diff for other paths",
      () => ({ approved: { source: "src/other.js", test: approved.test } }),
    ],
    ["an empty project", () => ({ project: "" })],
    ["a padded project", () => ({ project: " p " })],
    ["a bad deadline", () => ({ deadlineMs: Number.NaN })],
    ["a malformed candidate", () => ({ expectedCandidate: "abc" })],
  ];
  it.each(cases)("rejects %s before any callback", async (_name, over) => {
    const h = harness();
    const result = await verifyPatch(input(over()), h.callbacks);
    expect(result).toMatchObject({
      decision: "unverified",
      baseline: "not_run",
      scan: null,
      feedback: null,
    });
    expect(result.evidenceRefs).toEqual([]);
    expect(h.steps).toEqual([]);
    expect(h.gates).toEqual([]);
  });
});

describe("diff shape", () => {
  const good = (path: string, body = "@@ -1,1 +1,1 @@\n-a\n+b\n") =>
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${body}`;
  const t = good(approved.test);
  const s = good(approved.source);
  const second = good("src/other.js");
  const hostile: Array<[string, string, string]> = [
    ["an extra file after the hunk", t, `${s}${second}`],
    ["an extra file in the test diff", `${t}${good(".github/workflows/ci.yml")}`, s],
    ["a mode change", t, s.replace("--- a/", "old mode 100644\nnew mode 100755\n--- a/")],
    [
      "a new file",
      t,
      `diff --git a/src/new.js b/src/new.js\nnew file mode 100644\n--- /dev/null\n+++ b/src/new.js\n@@ -0,0 +1,1 @@\n+x\n`,
    ],
    [
      "a rename",
      t,
      `diff --git a/${approved.source} b/src/moved.js\nrename from ${approved.source}\nrename to src/moved.js\n`,
    ],
    ["a symlink mode", t, s.replace("\n---", "\nnew file mode 120000\n---")],
    [
      "a binary patch",
      t,
      `diff --git a/${approved.source} b/${approved.source}\nGIT binary patch\nliteral 1\n`,
    ],
    ["traversal in the header", good("src/../../etc/passwd.js"), s],
    ["the wrong test path", good("tests/other.test.js"), s],
    ["a source diff in the test slot", s, t],
    ["a no-newline marker", t, s.replace("+b\n", "+b\n\\ No newline at end of file\n")],
    ["CRLF line endings", t, s.replaceAll("\n", "\r\n")],
    ["a missing final newline", t, s.slice(0, -1)],
    ["trailing text after the hunks", t, `${s}garbage\n`],
    ["a hunk with too few lines", t, good(approved.source, "@@ -1,2 +1,2 @@\n-a\n+b\n")],
    ["a hunk with too many lines", t, good(approved.source, "@@ -1,1 +1,1 @@\n-a\n+b\n+c\n")],
    ["a hunk without a header", t, good(approved.source, "-a\n+b\n")],
    ["a context-only hunk", t, good(approved.source, "@@ -1,1 +1,1 @@\n a\n")],
    [
      "overlapping hunks",
      t,
      good(approved.source, "@@ -1,2 +1,2 @@\n-a\n+b\n c\n@@ -2,1 +2,1 @@\n-c\n+d\n"),
    ],
    ["a bidi control character", t, good(approved.source, "@@ -1,1 +1,1 @@\n-a\n+b\u202e\n")],
    ["a NUL byte", t, good(approved.source, "@@ -1,1 +1,1 @@\n-a\n+b\0\n")],
    ["no hunks", t, `${s.split("\n").slice(0, 3).join("\n")}\n`],
    ["an empty diff", t, ""],
  ];
  it.each(hostile)("rejects %s", async (_name, testDiff, implDiff) => {
    const h = harness();
    const result = await verifyPatch(custom(testDiff, implDiff), h.callbacks);
    expect(result).toMatchObject({ decision: "unverified", baseline: "not_run" });
    expect(h.steps).toEqual([]);
  });

  it("accepts a well-formed hand-written pair that matches its hashes", async () => {
    const h = harness();
    const result = await verifyPatch(custom(t, s), h.callbacks);
    expect(result.decision).toBe("ready_for_review");
  });
});

describe("callback isolation", () => {
  it("gives each call private copies so mutation cannot alter expectations or later steps", async () => {
    const h = harness({
      red: (r) => {
        const echoed = [...r.diffSha256];
        (r.diffs as string[])[0] = "evil";
        (r.diffSha256 as string[])[0] = sha256("evil");
        return { status: "failed", kind: "expected", diffSha256: echoed, evidenceRefs: ["ev-red"] };
      },
    });
    const original = repair();
    const result = await verifyPatch(input(), h.callbacks);
    expect(result.decision).toBe("ready_for_review");
    const p = original.proposal as Extract<PatchProposal, { status: "proposed" }>;
    expect(h.steps[2].diffs[0]).toBe(original.artifacts[p.test.ref]);
    expect(h.steps[2].diffSha256[0]).toBe(p.test.sha256);
  });

  it("rejects an executor that echoes mutated hashes", async () => {
    const h = harness({
      green: (r) => {
        (r.diffSha256 as string[])[0] = sha256("evil");
        return { status: "passed", diffSha256: [...r.diffSha256], evidenceRefs: ["ev-green"] };
      },
    });
    const result = await verifyPatch(input(), h.callbacks);
    expect(result).toMatchObject({ decision: "unverified", after: "not_run" });
  });

  it("exports the strict outcome schema", () => {
    expect(outcomeSchema.safeParse({ status: "passed", evidenceRefs: ["e"] }).success).toBe(true);
    expect(
      outcomeSchema.safeParse({ status: "passed", evidenceRefs: ["e"], log: "x" }).success,
    ).toBe(false);
  });
});

describe("check ordering and classification", () => {
  const run = (script: Script, over: Partial<VerifyInput> = {}) => {
    const h = harness(script);
    return verifyPatch(input(over), h.callbacks).then((result) => ({ result, h }));
  };
  const outcomes = (kind: "timeout" | "cancelled" | "error") => ({ status: kind }) as const;

  it("returns safe feedback when the test passes on the known-bad base", async () => {
    const { result, h } = await run({ red: { status: "passed", kind: undefined } });
    expect(result).toMatchObject({ decision: "needs_work", before: "pass", after: "not_run" });
    expect(result.feedback).toBe(FEEDBACK.redPassed);
    expect(h.steps.map((s) => s.step)).toEqual(["baseline", "red"]);
  });

  it.each(["baseline", "green", "repro", "suite"])(
    "never retries setup failure at %s",
    async (step) => {
      const { result, h } = await run({
        [step]: { status: "failed", kind: "setup", failureIds: ["environment"] },
      });
      expect(result).toMatchObject({ decision: "unverified", feedback: null });
      expect(h.steps.at(-1)?.step).toBe(step);
      expect(h.gates).toEqual([]);
    },
  );

  it("does not treat a setup error as the expected red or ask for a retry", async () => {
    const { result, h } = await run({ red: { kind: "setup" } });
    expect(result).toMatchObject({ decision: "unverified", before: "not_run", after: "not_run" });
    expect(result.feedback).toBeNull();
    expect(h.steps).toHaveLength(2);
    expect(h.gates).toEqual([]);
  });

  it("asks for a better test when red fails for another reason", async () => {
    const { result } = await run({ red: { kind: "other" } });
    expect(result).toMatchObject({ decision: "needs_work", before: "not_run" });
    expect(result.feedback).toBe(FEEDBACK.redBroken);
  });

  it("will not accept a red failure the executor did not classify", async () => {
    const { result } = await run({ red: { kind: undefined } });
    expect(result).toMatchObject({ decision: "unverified", before: "not_run", feedback: null });
  });

  it.each(["timeout", "cancelled", "error"] as const)("stops as unverified on %s", async (kind) => {
    for (const step of ["baseline", "red", "green", "repro", "suite"] as const) {
      const { result, h } = await run({ [step]: outcomes(kind) });
      expect(result).toMatchObject({ decision: "unverified", feedback: null, scan: null });
      expect(h.steps.at(-1)?.step).toBe(step);
      expect(h.gates).toEqual([]);
    }
  });

  it("reports a failing frozen test after the fix", async () => {
    const { result } = await run({
      green: {
        status: "failed",
        kind: "other",
        testFailure: `Failing test: passes the section source text to the function\nAssertion: Expected values to be strictly equal\nExpected: 'hello'\nActual: 'llo{{'`,
      },
    });
    expect(result).toMatchObject({
      decision: "needs_work",
      before: "fail",
      after: "fail",
      repro: "not_run",
    });
    expect(result.feedback).toBe(
      `${FEEDBACK.green}\n\nFixer test failure (sanitized):\nFailing test: passes the section source text to the function\nAssertion: Expected values to be strictly equal\nExpected: 'hello'\nActual: 'llo{{'`,
    );
  });

  it("reports a failing independent repro", async () => {
    const { result, h } = await run({ repro: { status: "failed" } });
    expect(result).toMatchObject({
      decision: "needs_work",
      after: "pass",
      repro: "fail",
      suite: "not_run",
    });
    expect(result.feedback).toBe(FEEDBACK.repro);
    expect(h.steps.map((s) => s.step)).toEqual(["baseline", "red", "green", "repro"]);
  });

  it("gives feedback only for failures that are new relative to the baseline", async () => {
    const { result, h } = await run({
      baseline: { status: "failed", failureIds: ["old-1", "old-2"] },
      suite: { status: "failed", failureIds: ["old-1", "new-1"] },
    });
    expect(result).toMatchObject({ decision: "needs_work", baseline: "fail", suite: "fail" });
    expect(result.feedback).toBe(FEEDBACK.suite);
    expect(JSON.stringify(result)).not.toMatch(/old-|new-1/);
    expect(h.gates).toEqual([]);
  });

  it("never certifies preexisting failures and gives no feedback for them", async () => {
    const { result, h } = await run({
      baseline: { status: "failed", failureIds: ["old-1", "old-2"] },
      suite: { status: "failed", failureIds: ["old-2"] },
    });
    expect(result).toMatchObject({
      decision: "unverified",
      baseline: "fail",
      suite: "fail",
      feedback: null,
    });
    expect(h.gates).toEqual([]);
  });

  it("treats every suite failure as new when the baseline was clean", async () => {
    const { result } = await run({ suite: { status: "failed", failureIds: ["x"] } });
    expect(result).toMatchObject({ decision: "needs_work", baseline: "pass", suite: "fail" });
  });

  it("cannot compare failures it was not told about", async () => {
    const noIds = await run({ suite: { status: "failed" } });
    expect(noIds.result).toMatchObject({
      decision: "unverified",
      suite: "not_run",
      feedback: null,
    });
    const noBase = await run({ baseline: { status: "failed" } });
    expect(noBase.result).toMatchObject({ decision: "unverified", baseline: "not_run" });
    expect(noBase.h.steps).toHaveLength(1);
    const dup = await run({ baseline: { status: "failed", failureIds: ["a", "a"] } });
    expect(dup.result.decision).toBe("unverified");
  });

  const bad: Array<[string, Script]> = [
    ["no evidence references", { green: { evidenceRefs: [] } }],
    ["an unsafe evidence reference", { green: { evidenceRefs: ["/Users/me/secret.log"] } }],
    [
      "too many evidence references",
      { green: { evidenceRefs: Array.from({ length: 33 }, (_, i) => `e${i}`) } },
    ],
    ["a missing diff echo", { green: { diffSha256: undefined } }],
    ["a different diff echo", { green: { diffSha256: [sha256("x"), sha256("y")] } }],
    ["a pass with failure ids", { green: { failureIds: ["x"] } }],
    ["a pass claiming a kind", { green: { kind: "expected" } }],
    ["an unknown status", { green: { status: "ok" as never } }],
    ["an extra field", { green: { output: "raw log" } as never }],
    ["a non-object", { green: () => "passed" }],
    ["a null", { green: () => null }],
    [
      "a throw",
      {
        green: () => {
          throw new Error("boom /Users/me");
        },
      },
    ],
    ["a rejection", { green: () => Promise.reject(new Error("boom")) }],
  ];
  it.each(bad)("fails closed on %s", async (_name, script) => {
    const { result, h } = await run(script);
    expect(result).toMatchObject({
      decision: "unverified",
      after: "not_run",
      feedback: null,
      scan: null,
    });
    expect(h.gates).toEqual([]);
    expect(JSON.stringify(result)).not.toMatch(/boom|Users|raw log/);
  });

  it("emits only fixed feedback text", async () => {
    for (const script of [
      { red: { status: "passed" } },
      { red: { kind: "other" } },
      { green: { status: "failed" } },
      { repro: { status: "failed" } },
      { suite: { status: "failed", failureIds: ["Error: token=abcdef123456 at /Users/me"] } },
    ] as Script[]) {
      const { result } = await run(script);
      expect(fixedFeedback.has(result.feedback as string) || result.feedback === null).toBe(true);
    }
  });
});

describe("timeout and cancellation", () => {
  it("stops a hung executor at the deadline", async () => {
    const callbacks = {
      execute: () => new Promise<StepOutcome>(() => undefined),
      gate: harness().callbacks.gate,
    };
    const started = Date.now();
    const result = await verifyPatch(input({ deadlineMs: Date.now() + 40 }), callbacks);
    expect(result).toMatchObject({ decision: "unverified", baseline: "not_run" });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("stops on an expired deadline or an already cancelled signal without calling anything", async () => {
    for (const over of [{ deadlineMs: Date.now() - 1 }, { signal: AbortSignal.abort() }]) {
      const h = harness();
      const result = await verifyPatch(input(over), h.callbacks);
      expect(result.decision).toBe("unverified");
      expect(h.steps).toEqual([]);
    }
  });

  it("passes an abort signal through and ignores results delivered after cancel", async () => {
    const controller = new AbortController();
    const seen: AbortSignal[] = [];
    const h = harness({
      green: (r) => {
        controller.abort();
        return { status: "passed", diffSha256: [...r.diffSha256], evidenceRefs: ["late"] };
      },
    });
    const callbacks = {
      ...h.callbacks,
      execute: (request: StepRequest, context: { signal: AbortSignal }) => {
        seen.push(context.signal);
        return h.callbacks.execute(request);
      },
    };
    const result = await verifyPatch(input({ signal: controller.signal }), callbacks as never);
    expect(result).toMatchObject({ decision: "unverified", before: "fail", after: "not_run" });
    expect(result.evidenceRefs).not.toContain("late");
    expect(seen.length).toBeGreaterThanOrEqual(3);
    expect(seen.every((s) => s.aborted)).toBe(true);
    expect(h.gates).toEqual([]);
  });

  it("does not trust a result when the clock passed the deadline during the call", async () => {
    const deadline = Date.now() + 60_000;
    const h = harness({
      green: (r) => {
        vi.spyOn(Date, "now").mockReturnValue(deadline + 1);
        return { status: "passed", diffSha256: [...r.diffSha256], evidenceRefs: ["late"] };
      },
    });
    try {
      const result = await verifyPatch(input({ deadlineMs: deadline }), h.callbacks);
      expect(result).toMatchObject({ decision: "unverified", before: "fail", after: "not_run" });
      expect(result.evidenceRefs).not.toContain("late");
      expect(h.steps.map((s) => s.step)).toEqual(["baseline", "red", "green"]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("does not trust a gate answer that arrives after the deadline", async () => {
    const deadline = Date.now() + 60_000;
    const h = harness({}, (r) => {
      vi.spyOn(Date, "now").mockReturnValue(deadline + 1);
      return {
        status: "pass",
        project: r.project,
        analysisId: "a-1",
        base: r.base,
        candidate,
        patchDigest: r.patchDigest,
      };
    });
    try {
      const result = await verifyPatch(input({ deadlineMs: deadline }), h.callbacks);
      expect(result).toMatchObject({ decision: "unverified", suite: "pass", scan: null });
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("treats a hung gate as unverified", async () => {
    const h = harness();
    const callbacks = { ...h.callbacks, gate: () => new Promise<GateOutcome>(() => undefined) };
    const result = await verifyPatch(input({ deadlineMs: Date.now() + 80 }), callbacks);
    // Steps finish immediately; only the gate hangs until the deadline.
    expect(result).toMatchObject({ decision: "unverified", suite: "pass", scan: null });
  });
});

describe("gate matching", () => {
  const verify = (gateOutcome: (r: GateRequest) => unknown, over: Partial<VerifyInput> = {}) => {
    const h = harness({}, gateOutcome);
    return verifyPatch(input(over), h.callbacks);
  };
  const pass = (r: GateRequest, over: Record<string, unknown> = {}) => ({
    status: "pass",
    project: r.project,
    analysisId: "analysis-9",
    base: r.base,
    candidate,
    patchDigest: r.patchDigest,
    ...over,
  });

  it("records a failed gate as new quality work with fixed feedback", async () => {
    const result = await verify((r) => pass(r, { status: "fail" }));
    expect(result).toMatchObject({
      decision: "needs_work",
      scan: { gate: "fail", analysisId: "analysis-9" },
    });
    expect(result.feedback).toBe(FEEDBACK.gate);
  });

  it("certifies only with an explicit matching expected candidate", async () => {
    const result = await verify((r) => pass(r), { expectedCandidate: candidate });
    expect(result.decision).toBe("ready_for_review");
  });

  it.each([undefined, null] as unknown[])(
    "never certifies without an expected candidate (%s), and does not ask the gate",
    async (expectedCandidate) => {
      const h = harness();
      const result = await verifyPatch(
        input({ expectedCandidate: expectedCandidate as never }),
        h.callbacks,
      );
      expect(result).toMatchObject({ decision: "unverified", suite: "pass", scan: null });
      expect(h.gates).toEqual([]);
    },
  );

  const mismatches: Array<[string, (r: GateRequest) => unknown, Partial<VerifyInput>?]> = [
    ["another project", (r) => pass(r, { project: "other" })],
    ["another base", (r) => pass(r, { base: "5".repeat(40) })],
    ["a stale patch digest", (r) => pass(r, { patchDigest: "0".repeat(64) })],
    ["the base as candidate", (r) => pass(r, { candidate: r.base })],
    ["an unexpected candidate", (r) => pass(r), { expectedCandidate: "6".repeat(40) }],
    ["a malformed candidate", (r) => pass(r, { candidate: "xyz" })],
    ["an invalid analysis id", (r) => pass(r, { analysisId: "../x" })],
    ["a missing analysis id", (r) => pass(r, { analysisId: undefined })],
    ["an extra field", (r) => pass(r, { log: "raw" })],
    ["an unknown status", (r) => pass(r, { status: "passed" })],
    ["a pending analysis", () => ({ status: "pending" })],
    ["a timed out analysis", () => ({ status: "timeout" })],
    ["a stale analysis", () => ({ status: "stale" })],
    ["a missing analysis", () => ({ status: "missing" })],
    ["an errored analysis", () => ({ status: "error" })],
    ["a non-object", () => "pass"],
    [
      "a throw",
      () => {
        throw new Error("nope");
      },
    ],
  ];
  it.each(mismatches)("never certifies %s", async (_name, gate, over) => {
    const result = await verify(gate, over);
    expect(result).toMatchObject({
      decision: "unverified",
      scan: null,
      feedback: null,
      suite: "pass",
    });
  });

  it("is not called when an earlier check failed", async () => {
    const h = harness({ suite: { status: "failed", failureIds: ["x"] } });
    await verifyPatch(input(), h.callbacks);
    expect(h.gates).toEqual([]);
  });
});
