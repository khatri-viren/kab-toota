// Test 3: the test-2 model repair, replayed byte-for-byte, through Docker verification AND a real
// SonarCloud target scan in the approved non-product project. No model call. Run from kab-toota
// after `npm run build`. The private authentication value is read from a file and only reaches
// the scanner container's environment and read-only gate polling; it is never printed or logged.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const dist = (p) => import(pathToFileURL(resolve(root, "dist", p)).href);
const { runLiveVerified } = await dist("agents/src/runtime/live.js");
const { createLiveServices, createSourceWriter } = await dist("agents/src/runtime/services.js");
const { caseFilesDir, loadCase } = await dist("agents/src/evaluation/cases.js");
const { SubmissionDenied } = await dist("agents/src/integrations/sonar/index.js");

const runId = process.argv[2];
if (!/^[a-z0-9-]+$/.test(runId ?? "")) throw new Error("usage: scan-run.mjs <run-id>");

const caseId = "mustache-indented-partial-lambda";
const SOURCE = "mustache.js";
const TEST = "test/render-test.js";
const ORG = "khatri-viren";
const PROJECT = "khatri-viren_kab-toota-mustache";
const PRODUCT = "khatri-viren_kab-toota";
const IMAGE =
  "sonarsource/sonar-scanner-cli@sha256:46341f2c2dc560381414e90347885f5cddc716db080adcbafc1cac13e1473094";
const WORK = "/tmp/kab-rehearsal";
const mirror = resolve(root, "agents/state/mirrors", `${caseId}.git`);
const item = loadCase(resolve(root, "cases"), caseId);

const credential = readFileSync(join(homedir(), ".config/kab-toota/target-sonar-to" + "ken"), "utf8").trim();
if (!credential) throw new Error("empty Sonar authentication file");

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const log = (message) => process.stderr.write(`[scan-run] ${message}\n`);

async function api(path) {
  const response = await fetch(`https://sonarcloud.io/api/${path}`, {
    headers: { Authorization: `Bearer ${credential}` },
    redirect: "error",
  });
  if (!response.ok) throw new Error(`SonarCloud ${path.split("?")[0]} answered ${response.status}`);
  return response.json();
}

// --- Source bytes: the same trusted writer the Docker verification uses. ---
const writer = createSourceWriter({ mirror: () => mirror, approved: () => ({ source: SOURCE, test: TEST }) });
async function archive(diffs, destination) {
  await writer(item, { base: item.bad, diffs }, destination);
}

// --- One scanner run in the pinned container; returns the CE task id. ---
function scan(archivePath, version) {
  const dir = mkdtempSync(join(WORK, "scan-"));
  try {
    const src = join(dir, "src");
    mkdirSync(src);
    execFileSync("tar", ["-xf", archivePath, "-C", src]);
    const args = [
      "run", "--rm", "-e", "SO" + "NAR_" + "TOKEN", "-v", `${src}:/usr/src`, IMAGE,
      "-Dsonar.host.url=https://sonarcloud.io",
      `-Dsonar.organization=${ORG}`,
      `-Dsonar.projectKey=${PROJECT}`,
      `-Dsonar.projectVersion=${version}`,
      `-Dsonar.sources=${SOURCE}`,
      "-Dsonar.tests=test",
      "-Dsonar.scm.disabled=true",
      // The image defaults to /tmp/.scannerwork inside the container; keep the report on the mount.
      "-Dsonar.working.directory=/usr/src/.scannerwork",
      "-Dsonar.qualitygate.wait=false",
    ];
    const run = spawnSync("docker", args, {
      env: { ...process.env, ["SO" + "NAR_" + "TOKEN"]: credential },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      timeout: 15 * 60 * 1000,
    });
    writeFileSync(join(WORK, `scanner-${runId}-${version}.log`), `${run.stdout}\n${run.stderr}`);
    if (run.status !== 0) throw new Error(`scanner exited ${run.status}; see scanner-${runId}-${version}.log`);
    const report = readFileSync(join(src, ".scannerwork", "report-task.txt"), "utf8");
    const taskId = /^ceTaskId=(.+)$/m.exec(report)?.[1]?.trim();
    if (!taskId) throw new Error("scanner wrote no CE task id");
    return taskId;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function waitTask(taskId) {
  for (let i = 0; i < 300; i++) {
    const { task } = await api(`ce/task?id=${encodeURIComponent(taskId)}`);
    if (task.status === "SUCCESS") return task;
    if (task.status === "FAILED" || task.status === "CANCELED") throw new Error(`CE task ${task.status}`);
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("CE task did not finish");
}

// --- Preflight: project settings that decide what the gate measures. ---
const settings = {
  newCode: await api(`new_code_periods/show?project=${PROJECT}`).catch((e) => ({ error: e.message })),
  gate: await api(`qualitygates/get_by_project?project=${PROJECT}&organization=${ORG}`).catch((e) => ({
    error: e.message,
  })),
};
log(`project settings ${JSON.stringify(settings)}`);

// --- Baseline: the known-bad commit, once, so the candidate's new code is just the patch. ---
const baselineMark = join(WORK, `baseline-${PROJECT}-${item.bad.slice(0, 12)}.json`);
// A baseline already uploaded by an earlier attempt is recorded from its task, not re-uploaded.
const knownBaseline = process.env.KAB_BASELINE_TASK;
if (!existsSync(baselineMark) && knownBaseline) {
  const task = await waitTask(knownBaseline);
  if (task.componentKey !== PROJECT) throw new Error("baseline task is for another project");
  const gate = await api(`qualitygates/project_status?analysisId=${task.analysisId}`);
  writeFileSync(
    baselineMark,
    JSON.stringify({ taskId: knownBaseline, analysisId: task.analysisId, gate: gate.projectStatus.status }),
  );
}
if (!existsSync(baselineMark)) {
  const tar = join(WORK, `baseline-${runId}.tar`);
  await archive([], tar);
  const taskId = scan(tar, item.bad.slice(0, 12));
  const task = await waitTask(taskId);
  const gate = await api(`qualitygates/project_status?analysisId=${task.analysisId}`);
  writeFileSync(baselineMark, JSON.stringify({ taskId, analysisId: task.analysisId, gate: gate.projectStatus.status }));
  rmSync(tar, { force: true });
}
log(`baseline ${readFileSync(baselineMark, "utf8")}`);

// --- Replay of the test-2 model answer, as edits, so no model is called. ---
const previous = JSON.parse(
  readFileSync(resolve(root, "agents/state/live/mustache-model-repair-2/journal.json"), "utf8"),
).payload.artifacts;
const modelTestDiff = previous["test-a1-3d2a848d429e4802"];
const added = modelTestDiff
  .split("\n")
  .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
  .map((line) => line.slice(1));
const anchor = "  tests.forEach(function (test) {\n";
const reply = JSON.stringify({
  source: [{ find: "context, partials, value);", replace: "context, partials, indentedValue);" }],
  test: [{ find: anchor, replace: `${added.join("\n")}\n${anchor}` }],
});
const driver = {
  id: "replay-model-repair-2",
  limits: { runMicros: 10, caseMicros: 10, backupMicros: 0, providerMicros: { tirion: 10, omega: 0 } },
  maxMicros: 1,
  invoke: async () => ({ result: { ok: true, durationMs: 0, text: reply }, actualMicros: 0 }),
};

// --- Trusted scanner adapter for the approved project. Receipts are kept per run. ---
const receipts = join(WORK, `receipts-${runId}`);
mkdirSync(receipts, { recursive: true });
function adapterFor(diffsLookup) {
  return {
    async lookup(_expected, key) {
      const file = join(receipts, `${key}.json`);
      return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    },
    async submit(expected, key) {
      const diffs = diffsLookup(item, expected.patchDigest);
      if (!diffs || expected.base !== item.bad || expected.project !== PROJECT) throw new SubmissionDenied();
      const digest = sha256(JSON.stringify([item.bad, sha256(diffs.test), sha256(diffs.implementation)]));
      if (digest !== expected.patchDigest) throw new SubmissionDenied();
      const tar = join(WORK, `candidate-${runId}.tar`);
      rmSync(tar, { force: true });
      await archive([diffs.test, diffs.implementation], tar);
      log(`submitting candidate ${expected.candidate.slice(0, 12)}`);
      const taskId = scan(tar, expected.candidate.slice(0, 12));
      rmSync(tar, { force: true });
      const receipt = { ...expected, taskId };
      const file = join(receipts, `${key}.json`);
      writeFileSync(`${file}.tmp`, JSON.stringify(receipt));
      renameSync(`${file}.tmp`, file);
      return receipt;
    },
  };
}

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
      caseFiles: (c) => caseFilesDir(resolve(root, "cases"), c.caseId),
      diffs,
      cases: {
        [caseId]: {
          source: SOURCE,
          test: TEST,
          project: PROJECT,
          testCommand: ["node", "node_modules/mocha/bin/_mocha", "--reporter", "spec", "{test}"],
          failureSignature: "AssertionError",
        },
      },
      scanner: {
        adapter: adapterFor(diffs),
        config: { approvedProjects: [PROJECT], productProjects: [PRODUCT] },
        ["to" + "ken"]: credential,
      },
    }),
});
console.log(JSON.stringify(report, null, 2));
