import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { synthetic } from "../../../contracts/fixtures/synthetic.js";
import { id, stages } from "../../../contracts/index.js";
import { loadCase } from "../evaluation/cases.js";
import { gitExecutable } from "../git/command.js";
import { isLiveModel, liveModels } from "../integrations/tirion/index.js";
import { fixtureWorkers } from "../runtime/fixtures.js";
import { liveDriver, liveWorkers } from "../runtime/live.js";
import { sampleDriver } from "../runtime/preflight.js";
import { runDemo, runWithVerification } from "../runtime/workflow.js";

const demo = z.enum(["demo", "resume"]);
const reservation = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.int().positive());

const liveFlags =
  "--case <caseId> [--case <caseId> ...] --profile (claude-plan|chatgpt) --model <model> " +
  `--budget <micros> [--approve-source <caseId> ...] [--stop-after ${stages.join("|")}]`;
const usage =
  `Usage: npm start -- demo <id> [--queue] [--stop-after ${stages.join("|")}]\n` +
  "       npm start -- resume <id> [--queue]\n" +
  "       npm start -- preflight <id> (--chatgpt|--claude-plan) <reservationMicros> (live; uses account quota)\n" +
  `       npm start -- run <runId> ${liveFlags}\n` +
  "       npm start -- resume <runId> <the same live flags> (live; uses account quota)\n" +
  `Models: ${Object.entries(liveModels)
    .map(([profile, models]) => `${profile}: ${models.join(", ")}`)
    .join("; ")}`;

const live = z
  .strictObject({
    action: z.enum(["run", "resume"]),
    runId: id,
    cases: z.array(id).min(1),
    profile: z.enum(["claude-plan", "chatgpt"]),
    model: z.string(),
    budget: reservation.pipe(z.int().min(2)),
    approved: z.array(id),
    stopAfter: z.enum(stages).optional(),
  })
  .refine((value) => isLiveModel(value.profile, value.model), "Unsupported model for profile")
  .refine((value) => new Set(value.cases).size === value.cases.length, "Duplicate case")
  .refine((value) => value.approved.every((caseId) => value.cases.includes(caseId)), {
    message: "Approved sources must be queued cases",
  });

function parseLive(argv: string[]) {
  try {
    const { positionals, values } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        case: { type: "string", multiple: true, default: [] },
        profile: { type: "string" },
        model: { type: "string" },
        budget: { type: "string" },
        "approve-source": { type: "string", multiple: true, default: [] },
        "stop-after": { type: "string" },
      },
    });
    if (positionals.length !== 2) return undefined;
    const parsed = live.safeParse({
      action: positionals[0],
      runId: positionals[1],
      cases: values.case,
      profile: values.profile,
      model: values.model,
      budget: values.budget,
      approved: values["approve-source"],
      stopAfter: values["stop-after"],
    });
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

const head = () =>
  execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

async function runLive(options: z.infer<typeof live>) {
  const { action, runId, cases, profile, model, budget, approved, stopAfter } = options;
  const controller = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => controller.abort(new Error(`Stopped by ${signal}`)));
  const stateDir = resolve("agents/state/live", runId);
  const casesDir = resolve("cases");
  const queue = cases.map((caseId) => loadCase(casesDir, caseId));
  const { workers, services } = liveWorkers({
    runId,
    stateDir,
    // Shared with `investigator/main.js prefetch`, which stores the locked dependencies there.
    sandboxDir: resolve("agents/state/sandbox"),
    casesDir,
    mirrorsDir: resolve("agents/state/mirrors"),
    approvedSources: approved,
    signal: controller.signal,
    progress: (summary) => console.error(`${new Date().toISOString()} ${summary}`),
  });
  console.error(
    `Live run with ${profile}/${model}. Source leaves the machine only for: ${approved.join(", ") || "none"}. ` +
      "Subscription usage is unknown, so the reservation stays open and blocks further model calls.",
  );
  const report = await runWithVerification({
    stateDir,
    reportsDir: join(stateDir, "reports"),
    runId,
    executionSha: head(),
    resume: action === "resume",
    stopAfter,
    queue,
    workers,
    driver: liveDriver({ profile, model, runMicros: budget }),
    services,
    signal: controller.signal,
  });
  const dir = `agents/state/live/${runId}`;
  console.log(`Private events: ${dir}/${runId}/events.jsonl`);
  if (!report) {
    console.log(`Paused after ${stopAfter}. Run npm start -- resume ${runId} with the same flags.`);
    return;
  }
  console.log(`Private reports: ${dir}/reports/${runId}.{json,md}`);
  console.log(JSON.stringify(report, null, 2));
}

async function runSample(argv: string[]) {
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
    .safeParse(argv);
  if (!args.success) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const [action, runId] = args.data;
  const multi = args.data[2] === "--queue";
  const stopAfter = args.data[2] === "--stop-after" ? args.data[3] : args.data[4];
  const driver =
    args.data[0] === "preflight"
      ? sampleDriver(args.data[3], args.data[2] === "--chatgpt" ? "chatgpt" : "claude-plan")
      : undefined;
  const folder = driver ? "preflight" : "demo";
  const stateDir = resolve("agents/state", folder);
  if (driver)
    console.error(
      "Live Tirion sample: one request. Reservation is not a provider billing cap. Actual charge unknown.",
    );
  const report = await runDemo({
    stateDir,
    runId,
    executionSha: head(),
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
}

const argv = process.argv.slice(2);
// A live run always names its cases; a demo resume never does.
const isLive = argv[0] === "run" || (argv[0] === "resume" && argv.includes("--case"));
const options = isLive ? parseLive(argv) : undefined;
if (isLive && !options) {
  console.error(usage);
  process.exitCode = 2;
} else {
  try {
    await (options ? runLive(options) : runSample(argv));
  } catch (error) {
    console.error(error instanceof Error ? error.message : isLive ? "Run failed" : "Demo failed");
    process.exitCode = 1;
  }
}
