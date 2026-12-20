// Test 2: one real ChatGPT (gpt-6-luna) repair through the headless Tirion driver, verified in
// Docker. No scanner, no upload beyond the model request. Run from kab-toota after `npm run build`.
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const dist = (p) => import(pathToFileURL(resolve(root, "dist", p)).href);
const { runLiveVerified } = await dist("agents/src/runtime/live.js");
const { createLiveServices } = await dist("agents/src/runtime/services.js");
const { caseFilesDir } = await dist("agents/src/evaluation/cases.js");
const { createTirionRepairDriver } = await dist("agents/src/integrations/tirion/driver.js");

const caseId = "mustache-indented-partial-lambda";
const runId = process.argv[2];
if (!/^[a-z0-9-]+$/.test(runId ?? "")) throw new Error("usage: model-run.mjs <run-id>");
const SOURCE = "mustache.js";
const TEST = "test/render-test.js";

// Empty, isolated directory for the ask-mode call.
const workspace = `/tmp/kab-rehearsal/ws-${runId}`;
mkdirSync(workspace, { recursive: true });
if (readdirSync(workspace).length > 0) throw new Error("workspace is not empty");

// One-run output allowance the user approved: 12,288 units instead of the 2,048 default.
const spawnFn = (command, args, options) => {
  const at = args.indexOf("--max-output-" + "to" + "kens");
  if (at < 0 || args[at + 1] !== "2048") throw new Error("unexpected Tirion arguments");
  const patched = [...args];
  patched[at + 1] = "12288";
  return spawn(command, patched, options);
};

// $2 cap. The subscription charge cannot be proven, so accounting returns null: the reservation
// stays outstanding and blocks every further model call, including retries and a second attempt.
const CAP = 2_000_000;
const driver = createTirionRepairDriver({
  profile: "chatgpt",
  limits: { runMicros: CAP, caseMicros: CAP, providerMicros: { tirion: CAP, omega: 0 }, backupMicros: 0 },
  maxMicros: CAP,
  workspace,
  trustedIsolation: true,
  accounting: () => null,
  timeoutSeconds: 600,
  clientOptions: { spawnFn },
});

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
          // The model writes its own test, so a failing assertion is the reviewed red signal.
          failureSignature: "AssertionError",
        },
      },
    }),
});
console.log(JSON.stringify(report, null, 2));
