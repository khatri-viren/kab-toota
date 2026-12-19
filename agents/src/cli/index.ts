import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { z } from "zod";
import { synthetic } from "../../../contracts/fixtures/synthetic.js";
import { id, stages } from "../../../contracts/index.js";
import { fixtureWorkers } from "../runtime/fixtures.js";
import { sampleDriver } from "../runtime/preflight.js";
import { runDemo } from "../runtime/workflow.js";

const demo = z.enum(["demo", "resume"]);
const reservation = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.int().positive());

const args = z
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
if (!args.success) {
  console.error(
    `Usage: npm start -- demo <id> [--queue] [--stop-after ${stages.join("|")}]\n` +
      "       npm start -- resume <id> [--queue]\n" +
      "       npm start -- preflight <id> (--chatgpt|--claude-plan) <reservationMicros> (live; uses account quota)",
  );
  process.exitCode = 2;
} else {
  const [action, runId] = args.data;
  const multi = args.data[2] === "--queue";
  const stopAfter = args.data[2] === "--stop-after" ? args.data[3] : args.data[4];
  const driver =
    args.data[0] === "preflight"
      ? sampleDriver(args.data[3], args.data[2] === "--chatgpt" ? "chatgpt" : "claude-plan")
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
