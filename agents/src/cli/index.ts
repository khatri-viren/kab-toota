import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { z } from "zod";
import { synthetic } from "../../../contracts/fixtures/synthetic.js";
import { deepPolicy, id, type Stage, stages } from "../../../contracts/index.js";
import { readAudit } from "../evaluation/audit.js";
import { gitExecutable } from "../git/command.js";
import { MUSTACHE_SONAR_PROJECT } from "../integrations/sonar/index.js";
import { isLiveModel, type SampleProfile } from "../integrations/tirion/index.js";
import { fixtureWorkers } from "../runtime/fixtures.js";
import { type LiveOptions, runLive } from "../runtime/live.js";
import { sampleDriver } from "../runtime/preflight.js";
import { runDemo } from "../runtime/workflow.js";
import { historyArgs, isHistoryFlag, parseHistoryFlags } from "./history.js";
import { loadSonarToken } from "./token.js";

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
const positiveMicros = z
  .string()
  .regex(/^[1-9]\d{0,14}$/)
  .transform(Number)
  .pipe(z.int().positive());
const budgetMicros = positiveMicros.refine((value) => value >= 2);
/** Conservative subscription accounting placeholder ($0.25 per unknown call, in micro-dollars). */
export const DEFAULT_UNKNOWN_CALL_MICROS = 250_000;
const profiles = z.enum(["claude-plan", "chatgpt"]);
const sonarProject = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,399}$/)
  .refine((key) => key !== "khatri-viren_kab-toota" && !key.startsWith("khatri-viren_kab-toota:"));
const sonarOrganization = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,254}$/);

interface RepairFlags {
  profile: SampleProfile;
  model: string;
  budgetMicros: number;
  estimateMicros?: number;
  approveSource: string[];
  /** Only the listed cases are scanned; each is also in `approveSource`. */
  sonar?: { project: string; organization: string; cases: string[] };
}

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
  let repair = false;
  let profile: SampleProfile | undefined;
  let model: string | undefined;
  let budget: number | undefined;
  let estimate: number | undefined;
  let project: string | undefined;
  let organization: string | undefined;
  const approveSource: string[] = [];
  const sonarCases: string[] = [];
  const historyFlags: (string | undefined)[] = [];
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
    } else if (isHistoryFlag(flag)) {
      historyFlags.push(flag, argv[index++]);
    } else if (flag === "--repair" && !repair) {
      repair = true;
    } else if (flag === "--profile" && profile === undefined) {
      const parsed = profiles.safeParse(argv[index++]);
      if (!parsed.success) return null;
      profile = parsed.data;
    } else if (flag === "--model" && model === undefined) {
      model = argv[index++];
      if (model === undefined) return null;
    } else if (flag === "--budget" && budget === undefined) {
      const parsed = budgetMicros.safeParse(argv[index++]);
      if (!parsed.success) return null;
      budget = parsed.data;
    } else if (flag === "--estimate" && estimate === undefined) {
      const parsed = positiveMicros.safeParse(argv[index++]);
      if (!parsed.success) return null;
      estimate = parsed.data;
    } else if (flag === "--approve-source") {
      const caseId = id.safeParse(argv[index++]);
      if (!caseId.success || approveSource.includes(caseId.data)) return null;
      approveSource.push(caseId.data);
    } else if (flag === "--sonar-project" && project === undefined) {
      const parsed = sonarProject.safeParse(argv[index++]);
      if (!parsed.success) return null;
      project = parsed.data;
    } else if (flag === "--sonar-case") {
      const caseId = id.safeParse(argv[index++]);
      if (!caseId.success || sonarCases.includes(caseId.data)) return null;
      sonarCases.push(caseId.data);
    } else if (flag === "--sonar-organization" && organization === undefined) {
      const parsed = sonarOrganization.safeParse(argv[index++]);
      if (!parsed.success) return null;
      organization = parsed.data;
    } else {
      return null;
    }
  }
  const allIds = [...caseIds, ...reserveIds];
  if (new Set(allIds).size !== allIds.length || (reserveIds.length > 0 && targetMs === 0))
    return null;
  const history = parseHistoryFlags(historyFlags, allIds);
  if (history === null) return null;
  const base = { runId: runId.data, caseIds, reserveIds, targetMs, resume, stopAfter, history };
  const repairOnly = [profile, model, budget, estimate, project, organization].some(
    (v) => v !== undefined,
  );
  if (!repair) return repairOnly || approveSource.length > 0 || sonarCases.length > 0 ? null : base;
  const unknownCallMicros =
    estimate ?? (profile === "claude-plan" ? DEFAULT_UNKNOWN_CALL_MICROS : undefined);
  if (
    profile === undefined ||
    model === undefined ||
    budget === undefined ||
    (unknownCallMicros !== undefined && unknownCallMicros > budget) ||
    !isLiveModel(profile, model) ||
    approveSource.length === 0 ||
    approveSource.some((caseId) => !allIds.includes(caseId)) ||
    (project === undefined) !== (organization === undefined) ||
    // Scanning is explicit: the project, organization and at least one approved case come together,
    // and the only destination is the reviewed Mustache project.
    (project === undefined) !== (sonarCases.length === 0) ||
    (project !== undefined && project !== MUSTACHE_SONAR_PROJECT) ||
    sonarCases.some((caseId) => !approveSource.includes(caseId))
  )
    return null;
  const flags: RepairFlags = { profile, model, budgetMicros: budget, approveSource };
  if (unknownCallMicros !== undefined) flags.estimateMicros = unknownCallMicros;
  if (project !== undefined && organization !== undefined)
    flags.sonar = { project, organization, cases: sonarCases };
  return { ...base, repair: flags };
}

function resumeCommand(options: NonNullable<ReturnType<typeof parseLiveArgs>>): string {
  const args = ["live", options.runId, ...options.caseIds];
  if (options.reserveIds.length > 0) args.push("--reserve", ...options.reserveIds);
  if (options.targetMs > 0) args.push("--target-minutes", String(options.targetMs / 60_000));
  if (options.history) args.push(...historyArgs(options.history));
  const { repair } = options as { repair?: RepairFlags };
  if (repair) {
    args.push("--repair", "--profile", repair.profile, "--model", repair.model);
    args.push("--budget", String(repair.budgetMicros));
    if (repair.estimateMicros !== undefined) args.push("--estimate", String(repair.estimateMicros));
    for (const caseId of repair.approveSource) args.push("--approve-source", caseId);
    if (repair.sonar) {
      args.push("--sonar-project", repair.sonar.project);
      args.push("--sonar-organization", repair.sonar.organization);
      for (const caseId of repair.sonar.cases) args.push("--sonar-case", caseId);
    }
  }
  args.push("--resume");
  return `npm start -- ${args.join(" ")}`;
}

function usage(): void {
  console.error(
    `Usage: npm start -- demo <id> [--queue] [--stop-after ${stages.join("|")}]\n` +
      "       npm start -- resume <id> [--queue]\n" +
      "       npm start -- preflight <id> (--chatgpt|--claude-plan) <reservationMicros> (live; uses account quota)\n" +
      "       npm start -- live <runId> <caseId> [caseId ...] [--resume] [--stop-after investigator|bisector|scribe] [--reserve <caseId> ...] [--target-minutes <n>]\n" +
      "           [--history-mode deep [--history-case <caseId>] ... [--history-max-revisions <2-120>] [--history-budget-minutes <1-65>]]\n" +
      "           [--repair --profile claude-plan|chatgpt --model <model> --budget <micros> [--estimate <micros>] --approve-source <caseId> ...\n" +
      "            [--sonar-project khatri-viren_kab-toota-mustache --sonar-organization <org> --sonar-case <approvedCaseId> ...]]\n" +
      "           (live; model calls; only --sonar-case cases are uploaded to the Mustache project)\n" +
      "       npm start -- audit <runId>",
  );
}

const argv = process.argv.slice(2);
if (argv[0] === "live") {
  const options = parseLiveArgs(argv);
  const repair = options && "repair" in options ? options.repair : undefined;
  const token = repair?.sonar ? loadSonarToken() : undefined;
  if (!options) {
    usage();
    process.exitCode = 2;
  } else if (repair?.sonar && !token) {
    console.error("Sonar flags need SONAR_TOKEN in the environment or the repository .env file.");
    process.exitCode = 2;
  } else {
    const controller = new AbortController();
    const handlers = ["SIGINT", "SIGTERM"] as const;
    const abort = () => controller.abort();
    for (const signal of handlers) process.once(signal, abort);
    try {
      let report: Awaited<ReturnType<typeof runLive>>;
      const { history, ...runOptions } = options;
      const investigationPolicy: LiveOptions["investigationPolicy"] = history
        ? ({ caseId }) =>
            history.caseIds.includes(caseId)
              ? deepPolicy({ maxRevisions: history.maxRevisions, budgetMs: history.budgetMs })
              : { mode: "fast" }
        : undefined;
      if (repair) {
        console.error(
          `Live verified run: real Tirion calls with ${repair.model}; the budget is a reservation, not a billing cap.` +
            (repair.sonar
              ? ` Verified candidates of ${repair.sonar.cases.join(", ")} are uploaded to ${repair.sonar.project}.`
              : ""),
        );
        // Loaded only here, so diagnosis-only runs never load the repair or scanner code.
        const { runVerifiedLive } = await import("./verified.js");
        report = await runVerifiedLive({
          runId: options.runId,
          caseIds: options.caseIds,
          reserveIds: options.reserveIds,
          targetMs: options.targetMs,
          resume: options.resume,
          stopAfter: options.stopAfter as "investigator" | "bisector" | "scribe" | undefined,
          signal: controller.signal,
          investigationPolicy,
          repair,
          token,
        });
        if (report) {
          const reports = join("agents/state/live", options.runId, "reports", options.runId);
          console.log(`Private reports: ${reports}.json and ${reports}.md`);
        }
      } else {
        report = await runLive({
          ...runOptions,
          signal: controller.signal,
          ...(investigationPolicy && { investigationPolicy }),
        });
      }
      const resume = resumeCommand(options);
      console.log(
        report
          ? JSON.stringify(report, null, 2)
          : controller.signal.aborted
            ? `Interrupted live run ${options.runId}; cleanup completed. Resume with ${resume}`
            : `Paused live run ${options.runId}; resume with ${resume}`,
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
    const executionSha = execFileSync(gitExecutable(), ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();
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
