import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { z } from "zod";
import { synthetic } from "../../../contracts/fixtures/synthetic.js";
import { id, stages, type Stage } from "../../../contracts/index.js";
import { readAudit } from "../evaluation/audit.js";
import { fixtureWorkers } from "../runtime/fixtures.js";
import { runLive } from "../runtime/live.js";
import { sampleDriver } from "../runtime/preflight.js";
import { runDemo } from "../runtime/workflow.js";

const demo = z.enum(["demo", "resume"]);
const reservation = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.int().positive());
const demoArgs = z
  .union([
    z.tuple([demo, id]),
    z.tuple([demo, id, z.literal("--queue")]),
    z.tuple([z.literal("demo"), id, z.literal("--stop-after"), z.enum(stages)]),
    z.tuple([
      z.literal("demo"),
      id,
      z.literal("--queue"),
      z.literal("--stop-after"),
      z.enum(stages),
    ]),
    z.tuple([z.literal("preflight"), id, z.enum(["--claude-plan", "--chatgpt"]), reservation]),
  ])
  .safeParse(process.argv.slice(2));

const stopStages = z.enum(["investigator", "bisector", "scribe"]);
const targetMinutes = z
  .string()
  .regex(/^[1-9]\d{0,4}$/)
  .transform(Number)
  .pipe(z.int().min(1).max(10_080));

function parseLiveArgs(argv: string[]) {
  if (argv.length < 3) return null;
  const runId = id.safeParse(argv[1]);
  if (!runId.success) return null;
  const caseIds: string[] = [];
  const reserveIds: string[] = [];
  let resume = false;
  let stopAfter: Stage | undefined;
  let targetMs = 0;
  let sawStop = false;
  let sawTarget = false;
  let sawReserve = false;
  let index = 2;
  const firstCase = id.safeParse(argv[index]);
  if (!firstCase.success || argv[index].startsWith("--")) return null;
  caseIds.push(firstCase.data);
  index += 1;
  while (index < argv.length && !argv[index].startsWith("--")) {
    const caseId = id.safeParse(argv[index]);
    if (!caseId.success) return null;
    caseIds.push(caseId.data);
    index += 1;
  }
  while (index < argv.length) {
    const flag = argv[index++];
    if (flag === "--resume" && !resume) {
      resume = true;
    } else if (flag === "--stop-after" && !sawStop) {
      const stage = stopStages.safeParse(argv[index++]);
      if (!stage.success) return null;
      stopAfter = stage.data;
      sawStop = true;
    } else if (flag === "--target-minutes" && !sawTarget) {
      const minutes = targetMinutes.safeParse(argv[index++]);
      if (!minutes.success) return null;
      targetMs = minutes.data * 60_000;
      sawTarget = true;
    } else if (flag === "--reserve" && !sawReserve) {
      if (index >= argv.length || argv[index].startsWith("--")) return null;
      sawReserve = true;
      let count = 0;
      while (index < argv.length && !argv[index].startsWith("--")) {
        const caseId = id.safeParse(argv[index++]);
        if (!caseId.success) return null;
        reserveIds.push(caseId.data);
        count += 1;
      }
      if (count === 0) return null;
    } else {
      return null;
    }
  }
  const allIds = [...caseIds, ...reserveIds];
  if (new Set(allIds).size !== allIds.length || (reserveIds.length > 0 && targetMs === 0))
    return null;
  return { runId: runId.data, caseIds, reserveIds, targetMs, resume, stopAfter };
}

function usage(): void {
  console.error(
    `Usage: npm start -- demo <id> [--queue] [--stop-after ${stages.join("|")}]\n` +
      "       npm start -- resume <id> [--queue]\n" +
      "       npm start -- preflight <id> (--chatgpt|--claude-plan) <reservationMicros> (live; uses account quota)\n" +
      "       npm start -- live <runId> <caseId> [caseId ...] [--resume] [--stop-after investigator|bisector|scribe] [--reserve <caseId> ...] [--target-minutes <n>]\n" +
      "       npm start -- audit <runId>",
  );
}

const argv = process.argv.slice(2);
if (argv[0] === "live") {
  const options = parseLiveArgs(argv);
  if (!options) {
    usage();
    process.exitCode = 2;
  } else {
    const controller = new AbortController();
    const handlers = ["SIGINT", "SIGTERM"] as const;
    const abort = () => controller.abort();
    for (const signal of handlers) process.once(signal, abort);
    try {
      const report = await runLive({ ...options, signal: controller.signal });
      const resumeArgs = ["live", options.runId, ...options.caseIds];
      if (options.reserveIds.length > 0) resumeArgs.push("--reserve", ...options.reserveIds);
      if (options.targetMs > 0)
        resumeArgs.push("--target-minutes", String(options.targetMs / 60_000));
      resumeArgs.push("--resume");
      console.log(
        report
          ? JSON.stringify(report, null, 2)
          : controller.signal.aborted
            ? `Interrupted live run ${options.runId}; cleanup completed. Resume with npm start -- ${resumeArgs.join(" ")}`
            : `Paused live run ${options.runId}; resume with npm start -- ${resumeArgs.join(" ")}`,
      );
    } catch {
      console.error("Live run failed; inspect private run state before retrying.");
      process.exitCode = 1;
    } finally {
      for (const signal of handlers) process.removeListener(signal, abort);
    }
  }
} else if (argv[0] === "audit") {
  const parsed = z.tuple([z.literal("audit"), id]).safeParse(argv);
  if (!parsed.success) {
    usage();
    process.exitCode = 2;
  } else {
    const [, runId] = parsed.data;
    const eventsFile = join("agents/state/live", runId, "events.jsonl");
    const reportFile = join("agents/state/live", runId, "reports", `${runId}.json`);
    try {
      console.log(JSON.stringify(readAudit(eventsFile, reportFile), null, 2));
    } catch {
      console.error("Audit failed; verify the private live-run artifacts.");
      process.exitCode = 1;
    }
  }
} else if (!demoArgs.success) {
  usage();
  process.exitCode = 2;
} else {
  const [action, runId] = demoArgs.data;
  const multi = demoArgs.data[2] === "--queue";
  const stopAfter = demoArgs.data[2] === "--stop-after" ? demoArgs.data[3] : demoArgs.data[4];
  const driver =
    demoArgs.data[0] === "preflight"
      ? sampleDriver(demoArgs.data[3], demoArgs.data[2] === "--chatgpt" ? "chatgpt" : "claude-plan")
      : undefined;
  const folder = driver ? "preflight" : "demo";
  try {
    const executionSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const stateDir = resolve("agents/state", folder);
    if (driver)
      console.error(
        "Live Tirion sample: one request. Reservation is not a provider billing cap. Actual charge unknown.",
      );
    const report = await runDemo({
      stateDir,
      runId,
      executionSha,
      resume: action === "resume",
      stopAfter,
      workers: fixtureWorkers(runId),
      driver,
      queue: [synthetic(runId).RegressionCase],
      reserve: multi ? [synthetic(runId, "synthetic-reserve").RegressionCase] : [],
      targetMs: multi ? 60_000 : 0,
    });
    console.log(`Synthetic example only. Events: agents/state/${folder}/${runId}/events.jsonl`);
    if (report)
      console.log(
        `Private sample reports: agents/state/${folder}/${runId}/reports/${runId}.{json,md}`,
      );
    if (driver && report?.cases[0]?.decision !== "unverified") process.exitCode = 1;
    console.log(
      report
        ? JSON.stringify(report, null, 2)
        : `Paused after ${stopAfter}. Run npm start -- resume ${runId}${multi ? " --queue" : ""}`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Demo failed");
    process.exitCode = 1;
  }
}
