import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import { PatchProposal } from "../../contracts/index.js";
import { FixerError, parseRepair, type RepairInput, repairPrompt } from "../src/fixer/index.js";
import { MAX_PROMPT_BYTES } from "../src/integrations/tirion/index.js";

const sourceText = "export function add(a, b) {\n  return a - b;\n}\n";
const testText =
  'import { expect, it } from "vitest";\nimport { add } from "../src/add.js";\n\nit("adds", () => {\n  expect(add(1, 1)).toBe(0);\n});\n';
const fixedSource = "export function add(a, b) {\n  return a + b;\n}\n";
const fixedTest = testText.replace("toBe(0)", "toBe(2)");
type Edit = { find: string; replace: string };
/** A reply that replaces each whole file through one edit. */
const answer = (source = fixedSource, test = fixedTest, base = sourceText) =>
  reply([{ find: base, replace: source }], [{ find: testText, replace: test }]);
const reply = (source: Edit[] | unknown, test: Edit[] | unknown) =>
  JSON.stringify({ source, test });

function input(over: Partial<RepairInput> = {}): RepairInput {
  const base = synthetic("run-1").InvestigationResult;
  return {
    investigation: base,
    attempt: 1,
    feedback: null,
    source: { path: "src/add.js", content: sourceText },
    test: { path: "tests/add.test.js", content: testText },
    failureSignature: "REPRO_ADD_UNCHANGED",
    ...over,
  };
}
const withInvestigation = (patch: Record<string, unknown>) =>
  input({ investigation: { ...input().investigation, ...patch } as never });
const rejects = (fn: () => unknown, message = /^invalid (fixer input|repair response): /) => {
  expect(fn).toThrow(FixerError);
  expect(fn).toThrow(message);
};

/** Minimal unified-diff applier: checks hunk headers, context and counts the way git apply does. */
function apply(original: string, diff: string): string {
  const old = original.slice(0, -1).split("\n");
  const rows = diff.slice(0, -1).split("\n");
  const out: string[] = [];
  let at = 0;
  for (let i = 3; i < rows.length; ) {
    const m = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(rows[i++]) as RegExpExecArray;
    const [oldStart, oldCount, newStart, newCount] = m.slice(1).map(Number);
    out.push(...old.slice(at, oldStart - 1));
    at = oldStart - 1;
    expect(out.length + 1).toBe(newStart);
    let seenOld = 0;
    let seenNew = 0;
    while (i < rows.length && !rows[i].startsWith("@@")) {
      const [kind, line] = [rows[i][0], rows[i].slice(1)];
      if (kind !== "+") {
        expect(old[at++]).toBe(line);
        seenOld++;
      }
      if (kind !== "-") {
        out.push(line);
        seenNew++;
      }
      i++;
    }
    expect([seenOld, seenNew]).toEqual([oldCount, newCount]);
  }
  out.push(...old.slice(at));
  return `${out.join("\n")}\n`;
}

describe("repairPrompt", () => {
  it("asks read-only for strict JSON with the boundary and both files", () => {
    const prompt = repairPrompt(input());
    expect(prompt.startsWith("Task:")).toBe(true);
    expect(prompt).toContain("read-only");
    expect(prompt).toContain("strict JSON only");
    expect(prompt).toContain("3".repeat(40));
    expect(prompt).toContain("src/add.js");
    expect(prompt).toContain("expected 2, received 0");
    expect(prompt).not.toContain('"verifierFeedback": "');
    expect(prompt).toContain('"find"');
    expect(prompt).toContain("reported symptom's exact failure signature");
    expect(prompt).toContain('"failureSignature": "REPRO_ADD_UNCHANGED"');
    expect(prompt).toContain("test file may be the source of a mistaken expectation or fixture");
    expect(prompt).toContain("use its expected and actual values to diagnose the failure");
    expect(prompt).toContain("() => (text) => ...");
    expect(prompt).toContain('"symptom": null');
    expect(prompt).toContain('"introducingChange": null');
    expect(prompt).toContain('"introducedBy": "');
    expect(prompt).toContain('"passingParent": "');
  });
  it("includes a clean symptom and culprit diff, and withholds unsafe or oversized ones", () => {
    const diff = "diff --git a/src/add.js b/src/add.js\n-  return a + b;\n+  return a - b;\n";
    const prompt = repairPrompt(
      input({ context: { symptom: "  Adding returns the difference.\n", culpritDiff: diff } }),
    );
    expect(prompt).toContain('"symptom": "Adding returns the difference."');
    expect(prompt).toContain("+  return a - b;");
    expect(prompt).toContain('"introducedBy": "');
    expect(prompt).toContain('"passingParent": "');
    const secret = ["gh", "p_", "a".repeat(30)].join("");
    for (const context of [
      { symptom: `uses ${secret}` },
      { symptom: "x".repeat(1100) },
      { symptom: "bad \u202e text" },
      { culpritDiff: diff.replace("\n-", "\r\n-") },
      { culpritDiff: `${diff}${"+x\n".repeat(6000)}` },
    ]) {
      const text = repairPrompt(input({ context }));
      expect(text).toContain("(withheld)");
      expect(text).not.toContain(secret);
      expect(text).not.toContain("+x\n+x");
    }
    for (const context of [null, [], { symptom: 5 }, { other: "x" }]) {
      rejects(() => repairPrompt(input({ context } as never)));
    }
  });
  it("accepts a 64 KiB file made mostly of JSON-escaped characters", () => {
    // A file made mostly of quotes and backslashes doubles in JSON encoding.
    const content = `${'"\\'.repeat(32 * 1024 - 1)}"\n`;
    const prompt = repairPrompt(
      input({
        source: { path: "src/a.js", content },
        test: { path: "tests/a.test.js", content: testText },
        context: { symptom: "s".repeat(1000), culpritDiff: '"\\'.repeat(5000) },
      }),
    );
    expect(Buffer.byteLength(content)).toBe(64 * 1024);
    expect(Buffer.byteLength(prompt)).toBeLessThanOrEqual(MAX_PROMPT_BYTES);
  });
  it("includes actionable feedback on the second attempt and withholds unsafe observations", () => {
    expect(
      repairPrompt(input({ attempt: 2, feedback: " suite failed after the change " })),
    ).toContain("suite failed after the change");
    const long = withInvestigation({
      probes: input().investigation.probes.map((p) =>
        p.result === "bad" && p.commit === "3".repeat(40) ? { ...p, reason: "x".repeat(300) } : p,
      ),
    });
    const prompt = repairPrompt(long);
    expect(prompt).toContain("(withheld)");
    expect(prompt).not.toContain("xxxxx");
  });
  it("accepts two 64 KiB ordinary files in a prompt under the expanded Tirion limit", () => {
    // One long line per file stays below MAX_FILE_LINES while exercising the byte ceiling.
    const source = `${"s".repeat(64 * 1024 - 1)}\n`;
    const test = `${"t".repeat(64 * 1024 - 1)}\n`;
    const prompt = repairPrompt(
      input({
        source: { path: "src/a.js", content: source },
        test: { path: "tests/a.test.js", content: test },
      }),
    );
    expect(Buffer.byteLength(source)).toBe(64 * 1024);
    expect(Buffer.byteLength(test)).toBe(64 * 1024);
    expect(Buffer.byteLength(prompt)).toBeLessThanOrEqual(MAX_PROMPT_BYTES);
  });
  it("fits an ordinary 60 KiB source plus 20 KiB test in the Tirion prompt", () => {
    const source = `${`// ${"ordinary-source ".repeat(4000)}\n`.slice(0, 60 * 1024 - 1)}\n`;
    const test = `${`// ${"ordinary-test ".repeat(2000)}\n`.slice(0, 20 * 1024 - 1)}\n`;
    const prompt = repairPrompt(
      input({
        source: { path: "src/a.js", content: source },
        test: { path: "tests/a.test.js", content: test },
      }),
    );
    expect(Buffer.byteLength(source)).toBe(60 * 1024);
    expect(Buffer.byteLength(test)).toBe(20 * 1024);
    expect(Buffer.byteLength(prompt)).toBeLessThanOrEqual(MAX_PROMPT_BYTES);
  });
});

describe("parseRepair", () => {
  it("builds a valid proposal and separate git-style diffs keyed by ref", () => {
    const { proposal, artifacts } = parseRepair(input(), answer());
    expect(PatchProposal.parse(proposal)).toEqual(proposal);
    if (proposal.status !== "proposed") throw new Error("expected proposed");
    expect(proposal.base).toBe("3".repeat(40));
    expect(proposal.attempt).toBe(1);
    expect(Object.keys(artifacts).sort()).toEqual(
      [proposal.implementation.ref, proposal.test.ref].sort(),
    );
    expect(proposal.test.ref).not.toBe(proposal.implementation.ref);
    for (const part of [proposal.test, proposal.implementation]) {
      expect(createHash("sha256").update(artifacts[part.ref]).digest("hex")).toBe(part.sha256);
    }
    const impl = artifacts[proposal.implementation.ref];
    const test = artifacts[proposal.test.ref];
    expect(impl).toBe(
      [
        "diff --git a/src/add.js b/src/add.js",
        "--- a/src/add.js",
        "+++ b/src/add.js",
        "@@ -1,3 +1,3 @@",
        " export function add(a, b) {",
        "-  return a - b;",
        "+  return a + b;",
        " }",
        "",
      ].join("\n"),
    );
    expect(test).toContain("--- a/tests/add.test.js\n+++ b/tests/add.test.js\n");
    expect(impl).not.toContain("tests/");
    expect(apply(sourceText, impl)).toBe(fixedSource);
    expect(apply(testText, test)).toBe(fixedTest);
  });
  it("is deterministic and content-unique per attempt", () => {
    const a = parseRepair(input(), answer());
    expect(parseRepair(input(), ` ${answer()}\n`)).toEqual(a);
    const other = parseRepair(input(), answer(fixedSource.replace("+", "+ ")));
    expect(other.proposal).not.toEqual(a.proposal);
    const second = parseRepair(input({ attempt: 2, feedback: "suite still fails" }), answer());
    expect(second.proposal.attempt).toBe(2);
    expect(Object.keys(second.artifacts)).not.toEqual(Object.keys(a.artifacts));
  });
  it("round-trips multi-hunk, insert, delete and whole-file changes", () => {
    const numbered = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => `line ${from + i}\n`).join("");
    const before = numbered(1, 40);
    const cases = [
      before.replace("line 3\n", "changed 3\n").replace("line 30\n", "changed 30\nextra\n"),
      before.replace("line 1\n", "").replace("line 40\n", "line 40\nmore\n"),
      numbered(100, 105),
      `top\n${before}`,
      before.replace("line 20\n", ""),
    ];
    for (const after of cases) {
      const { proposal, artifacts } = parseRepair(
        input({ source: { path: "src/lines.ts", content: before } }),
        answer(after, fixedTest, before),
      );
      if (proposal.status !== "proposed") throw new Error("expected proposed");
      expect(apply(before, artifacts[proposal.implementation.ref])).toBe(after);
    }
  });
  it("applies targeted edits in order and diffs only what they change", () => {
    const { proposal, artifacts } = parseRepair(
      input(),
      reply(
        [{ find: "  return a - b;\n", replace: "  return a + b;\n" }],
        [
          { find: "toBe(0)", replace: "toBe(3)" },
          { find: "toBe(3)", replace: "toBe(2)" },
        ],
      ),
    );
    expect(proposal).toEqual(parseRepair(input(), answer()).proposal);
    if (proposal.status !== "proposed") throw new Error("expected proposed");
    expect(apply(testText, artifacts[proposal.test.ref])).toBe(fixedTest);
  });
  it("rejects edits that are missing, ambiguous, malformed or too many", () => {
    const ok = [{ find: "toBe(0)", replace: "toBe(2)" }];
    const source = (edits: unknown) => reply(edits, ok);
    const bad = [
      source([]),
      source("export function add"),
      source([{ find: "not in the file", replace: "x" }]),
      source([{ find: "a", replace: "b" }]),
      source([{ find: "", replace: "x" }]),
      source([{ find: "a - b", replace: 5 }]),
      source([{ find: "a - b", replace: "a + b", path: "src/x.js" }]),
      source([{ find: "a - b" }]),
      source([null]),
      source([["a - b", "a + b"]]),
      source(Array.from({ length: 9 }, () => ({ find: "a - b", replace: "a - b" }))),
      source([{ find: sourceText, replace: "" }]),
      source([{ find: "a - b", replace: "a + b\r" }]),
    ];
    for (const text of bad) rejects(() => parseRepair(input(), text));
  });
  it("assigns fixed reason codes to response format, size and edit validation failures", () => {
    const cases = [
      ["not json", "invalid_proposal_format"],
      ["x".repeat(130 * 1024), "invalid_proposal_size"],
      [reply([], []), "invalid_proposal_edit_count"],
      [reply([{ find: "absent", replace: "x" }], []), "invalid_proposal_edit_match"],
      [JSON.stringify({ source: fixedSource, test: fixedTest, path: "src/other.js" }), "invalid_proposal_path"],
    ] as const;
    for (const [text, failureCode] of cases) {
      try {
        parseRepair(input(), text);
        throw new Error("expected rejection");
      } catch (error) {
        expect(error).toBeInstanceOf(FixerError);
        expect((error as FixerError).failureCode).toBe(failureCode);
      }
    }
  });
  it("rejects malformed, non-strict or oversized model output", () => {
    const bad = [
      "",
      "   ",
      "not json",
      `\`\`\`json\n${answer()}\n\`\`\``,
      `Here you go: ${answer()}`,
      "[]",
      "null",
      '"text"',
      JSON.stringify({ source: fixedSource }),
      JSON.stringify({ source: fixedSource, test: fixedTest, path: "src/x.js" }),
      JSON.stringify({ source: fixedSource, test: 5 }),
      JSON.stringify({ source: fixedSource, test: "" }),
      '{"source":"a","test":"b","__proto__":{}}',
      " ".repeat(130 * 1024) + answer(),
    ];
    for (const text of bad) rejects(() => parseRepair(input(), text));
    rejects(() => parseRepair(input(), undefined as never));
  });
  it("rejects unchanged files and unsafe replacement text", () => {
    rejects(() => parseRepair(input(), answer(sourceText)));
    rejects(() => parseRepair(input(), answer(fixedSource, testText)));
    const secret = `const k = "${["sk", "abcdefghijklmnopqrstuvwx"].join("-")}";\n`;
    const unsafe = [
      "return 1;",
      `${fixedSource}\r\n`,
      `${fixedSource}\0`,
      `${fixedSource}\u202e`,
      `${fixedSource.slice(0, -1)}\ud800\n`,
      `${fixedSource}${secret}`,
      `${fixedSource}// /Users/someone/work\n`,
      `${fixedSource}${"x".repeat(64 * 1024)}\n`,
      `${fixedSource}${"\n".repeat(2100)}`,
    ];
    for (const source of unsafe) rejects(() => parseRepair(input(), answer(source)));
    rejects(() => parseRepair(input(), answer(fixedSource, `${fixedTest}${secret}`)));
  });
  it("never echoes input, model output or secrets in errors", () => {
    const secret = ["gh", "p_", "a".repeat(30)].join("");
    const attempts: Array<() => unknown> = [
      () => parseRepair(input(), `{"source": "${secret}", broken`),
      () => parseRepair(input(), answer(`${fixedSource}// ${secret}\n`)),
      () => parseRepair(input(), reply([{ find: secret, replace: "x" }], [])),
      () => parseRepair(input({ attempt: 2, feedback: `fix it ${secret}` }), answer()),
      () => repairPrompt(input({ source: { path: `src/${secret}/../x.js`, content: sourceText } })),
      () =>
        repairPrompt(
          input({ test: { path: "tests/add.test.js", content: `${testText}${secret}\n` } }),
        ),
    ];
    for (const run of attempts) {
      try {
        run();
        throw new Error("expected failure");
      } catch (error) {
        expect(error).toBeInstanceOf(FixerError);
        expect((error as Error).message).not.toContain(secret);
        expect((error as Error).message).not.toContain("broken");
        expect((error as Error).message.length).toBeLessThan(80);
      }
    }
  });
});

describe("trusted input validation", () => {
  const files = (source: string, test: string) =>
    input({
      source: { path: source, content: sourceText },
      test: { path: test, content: testText },
    });
  it("accepts reviewed js/ts paths regardless of layout", () => {
    for (const [source, test] of [
      ["src/lib/add-two.ts", "tests/lib/add_two.test.ts"],
      ["add.js", "test/add-test.js"],
      ["lib/js-yaml/loader.js", "test/loader.js"],
    ]) {
      expect(() => repairPrompt(files(source, test))).not.toThrow();
    }
  });
  it("rejects traversal, hidden and odd paths", () => {
    const sources = [
      "src/add.json",
      "src/add.mjs",
      "src/../add.js",
      "../src/add.js",
      "/src/add.js",
      "src//add.js",
      "src/.hidden.js",
      "src/a b.js",
      "src/add.js/",
      "src/a/b/c/d/add.js",
      "src/node_modules/x.js",
      "src\\add.js",
      `src/${"a".repeat(130)}.js`,
      "",
    ];
    for (const path of sources) rejects(() => repairPrompt(files(path, "tests/add.test.js")));
    for (const path of [
      "tests/../src/a.js",
      ".git/config.js",
      "tests/.git.js",
      "test/Node_Modules/add.test.js",
    ]) {
      rejects(() => repairPrompt(files("src/add.js", path)));
    }
    rejects(() => repairPrompt(files("src/add.js", "src/add.js")));
  });
  it("rejects extra, missing and non-string file fields", () => {
    const base = input();
    rejects(() => repairPrompt({ ...base, source: { ...base.source, mode: "100755" } } as never));
    rejects(() => repairPrompt({ ...base, test: { path: "tests/a.js" } } as never));
    rejects(() => repairPrompt({ ...base, source: null } as never));
    rejects(() => repairPrompt({ ...base, test: { path: "tests/a.js", content: 5 } } as never));
    rejects(() => repairPrompt(null as never));
  });
  it("rejects empty, oversized, binary, CRLF and unterminated content", () => {
    const content = (text: string) => input({ source: { path: "src/add.js", content: text } });
    for (const text of [
      "",
      "\n",
      "x",
      "a\r\nb\n",
      "a\0b\n",
      "a\u0001\n",
      "\ufeffa\n",
      "a\ud800\n",
      `${"x".repeat(64 * 1024)}\n`,
    ]) {
      if (text === "\n") expect(() => repairPrompt(content(text))).not.toThrow();
      else rejects(() => repairPrompt(content(text)));
    }
  });
  it("requires an actionable second-attempt feedback and none on the first", () => {
    rejects(() => repairPrompt(input({ feedback: "suite failed" })));
    for (const feedback of [null, "", "  ", "fail", "x".repeat(600), "bad \u0007 feedback text"]) {
      rejects(() => repairPrompt(input({ attempt: 2, feedback })));
    }
    for (const attempt of [0, 3, 1.5, "1"]) {
      rejects(() => repairPrompt(input({ attempt } as never)));
    }
    expect(() => repairPrompt(input({ attempt: 2, feedback: "suite failed" }))).not.toThrow();
  });
  it("requires a confirmed, distinct and consistent boundary", () => {
    const base = input().investigation;
    const [good, bad, culprit] = ["1", "3", "2"].map((c) => c.repeat(40));
    const probe = (commit: string, result: "good" | "bad" | "skip") => ({
      commit,
      result,
      reason: "r",
    });
    const bad_ = [
      { verdict: "ambiguous" },
      { verdict: "flaky" },
      { culprit: null },
      { parent: null },
      { parent: culprit },
      { candidates: [] },
      { candidates: [culprit, good] },
      { candidates: [good] },
      { good: bad },
      { probes: [] },
      { probes: base.probes.filter((p) => p.commit !== good) },
      { probes: [...base.probes, probe(culprit, "good")] },
      { probes: base.probes.map((p) => (p.commit === culprit ? { ...p, result: "skip" } : p)) },
      { probes: base.probes.map((p) => (p.commit === bad ? { ...p, result: "good" } : p)) },
      { schemaVersion: 2 },
      { extra: true },
    ];
    for (const patch of bad_) rejects(() => repairPrompt(withInvestigation(patch)));
    rejects(() => repairPrompt({ ...input(), investigation: null } as never));
    expect(() =>
      repairPrompt(withInvestigation({ probes: [...base.probes, probe(culprit, "bad")] })),
    ).not.toThrow();
  });
});
