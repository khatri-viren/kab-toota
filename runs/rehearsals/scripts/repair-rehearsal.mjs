// Rehearsal: real Docker verification of a hand-written Mustache fix. No model call, no scanner,
// no upload. Run from the kab-toota directory after `npm run build`.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const dist = (p) => import(pathToFileURL(resolve(root, "dist", p)).href);
const { runLiveVerified } = await dist("agents/src/runtime/live.js");
const { createLiveServices } = await dist("agents/src/runtime/services.js");
const { caseFilesDir } = await dist("agents/src/evaluation/cases.js");

const caseId = "mustache-indented-partial-lambda";
const runId = process.argv[2] ?? "mustache-repair-rehearsal-1";
const bad = "6c3608bfb9fa74684cd9e22f5bb4c097f87484ef";
const mirror = resolve(root, "agents/state/mirrors", `${caseId}.git`);
const SOURCE = "mustache.js";
const TEST = "test/render-test.js";

const show = (path) =>
  execFileSync("git", ["-C", mirror, "show", `${bad}:${path}`], { encoding: "utf8" });

// The upstream fix: the partial's own (indented) text is the original template for its tokens.
const before = "context, partials, value);";
const sourceText = show(SOURCE);
if (sourceText.split(before).length !== 2) throw new Error("fix anchor not found exactly once");
const fixedSource = sourceText.replace(before, "context, partials, indentedValue);");

const added = `
  it('Function sections in an indented partial receive their own text.', function () {
    var received = [];
    var view = { wrap: function () { return function (text) { received.push(text); return text; }; } };
    Mustache.render('<div>\\n    {{>item}}\\n</div>\\n', view, { item: '<p>\\n{{#wrap}}hello world{{/wrap}}\\n</p>\\n' });
    assert.equal(received.length, 1);
    assert.equal(received[0], 'hello world', 'KAB_PARTIAL_SECTION_WRONG_TEXT');
  });
`;
const testText = show(TEST).replace(/\n$/, "");
if (!testText.endsWith("});")) throw new Error("unexpected test file ending");
const newTest = `${testText.slice(0, -3)}${added.replace(/\n$/, "")}\n});\n`;

const driver = {
  id: "scripted-local-patch",
  limits: {
    runMicros: 10,
    caseMicros: 10,
    backupMicros: 0,
    providerMicros: { tirion: 10, omega: 0 },
  },
  maxMicros: 1,
  invoke: async () => ({
    result: {
      ok: true,
      durationMs: 0,
      text: JSON.stringify({ source: fixedSource, test: newTest }),
    },
    actualMicros: 0,
  }),
};

const report = await runLiveVerified({
  runId,
  caseIds: [caseId],
  reserveIds: [],
  targetMs: 0,
  resume: false,
  signal: new AbortController().signal,
  driver,
  repairPaths: { [caseId]: { source: SOURCE, test: TEST } },
  createServices: (diffs) =>
    createLiveServices({
      runId,
      stateDir: resolve(root, "agents/state/sandbox"),
      caseFiles: (item) => caseFilesDir(resolve(root, "cases"), item.caseId),
      diffs,
      cases: {
        [caseId]: {
          source: SOURCE,
          test: TEST,
          project: "rehearsal-mustache",
          testCommand: ["node", "node_modules/mocha/bin/_mocha", "--reporter", "spec", "{test}"],
          failureSignature: "KAB_PARTIAL_SECTION_WRONG_TEXT",
        },
      },
    }),
});
console.log(JSON.stringify(report, null, 2));
