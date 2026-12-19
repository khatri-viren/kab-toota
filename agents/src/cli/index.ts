import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { z } from "zod";
import { synthetic } from "../../../contracts/fixtures/synthetic.js";
import { id, stages } from "../../../contracts/index.js";
import { fixtureWorkers } from "../runtime/fixtures.js";
import { runDemo } from "../runtime/workflow.js";

const args = z
  .union([
    z.tuple([z.enum(["demo", "resume"]), id]),
    z.tuple([z.literal("demo"), id, z.literal("--stop-after"), z.enum(stages)]),
  ])
  .safeParse(process.argv.slice(2));
if (!args.success) {
  console.error(
    `Usage: npm start -- demo <id> [--stop-after ${stages.join("|")}] or npm start -- resume <id>`,
  );
  process.exitCode = 2;
} else {
  const [action, runId, , stopAfter] = args.data;
  try {
    const executionSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const stateDir = resolve("agents/state/demo");
    const report = await runDemo({
      stateDir,
      runId,
      executionSha,
      resume: action === "resume",
      stopAfter,
      workers: fixtureWorkers(runId),
      queue: [synthetic(runId).RegressionCase],
    });
    console.log(`Synthetic demo only. Events: agents/state/demo/${runId}/events.jsonl`);
    console.log(
      report
        ? JSON.stringify(report, null, 2)
        : `Paused after ${stopAfter}. Run npm start -- resume ${runId}`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Demo failed");
    process.exitCode = 1;
  }
}
