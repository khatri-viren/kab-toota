// Runs one case on its own, without Omega. Running the same command again resumes it.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { id } from "../../../contracts/index.js";
import { caseFilesDir, loadCase } from "../evaluation/cases.js";
import { createDockerExecutor, type DockerExecutorOptions } from "../execution/executor.js";
import { within } from "../execution/files.js";
import { qualifySuite } from "../evaluation/suite.js";
import { createEngine } from "./engine.js";

const USAGE =
  "Usage: node dist/agents/src/investigator/main.js run|prefetch|suite <caseId> --run <runId> " +
  "[--repo <path>] [--cases <dir>] [--state <dir>] (--cases and --state inside the working directory)";
/** docs/PLAN.md §11. Applies to each invocation; the overnight runtime keeps its own deadline. */
const CASE_BUDGET_MS = 90 * 60 * 1000;

function parse() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      run: { type: "string" },
      repo: { type: "string" },
      cases: { type: "string", default: "cases" },
      state: { type: "string", default: "agents/state" },
    },
  });
  const [action, caseId, ...extra] = positionals;
  if ((action !== "run" && action !== "prefetch" && action !== "suite") || extra.length > 0) throw new Error(USAGE);
  return {
    action,
    caseId: id.parse(caseId),
    runId: id.parse(values.run),
    repo: values.repo,
    casesDir: within(process.cwd(), values.cases),
    stateDir: within(process.cwd(), values.state),
  };
}

async function main(): Promise<void> {
  const { action, caseId, runId, repo, casesDir, stateDir } = parse();
  const manifest = loadCase(casesDir, caseId);
  const controller = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => controller.abort());
  const context = {
    runId,
    caseId,
    deadlineMs: Date.now() + CASE_BUDGET_MS,
    signal: controller.signal,
    progress: (summary: string) => console.error(`${new Date().toISOString()} ${summary}`),
  };
  const createExecutor = (source: DockerExecutorOptions["source"]) =>
    createDockerExecutor({
      stateDir: join(stateDir, "sandbox"),
      source,
      caseFiles: (item) => caseFilesDir(casesDir, item.caseId),
    });

  if (action === "prefetch") {
    const executor = await createExecutor(async () => {
      throw new Error("Prefetching does not read the repository");
    });
    console.log(JSON.stringify(await executor.prefetchDependencies(manifest, context)));
    return;
  }

  if (action === "suite") {
    const executor = await createExecutor(async () => {
      throw new Error("Suite qualification uses only the reviewed bad-commit archive");
    });
    const evidence = await qualifySuite({
      manifest,
      mirror: join(stateDir, "mirrors", `${caseId}.git`),
      stateDir,
      repoRoot: process.cwd(),
      context,
      executor,
    });
    console.log(JSON.stringify(evidence));
    return;
  }

  const engine = await createEngine({
    runId,
    stateDir,
    repository: () => repo ?? join(stateDir, "mirrors", `${caseId}.git`),
    createExecutor,
    context: () => context,
  });
  const investigation = await engine.investigate(manifest);
  const text = `${JSON.stringify(investigation, null, 2)}\n`;
  // Rebuilt from the saved ledger by every run, so an interrupted write repairs itself.
  const results = within(stateDir, "results", runId);
  await mkdir(results, { recursive: true, mode: 0o700 });
  await writeFile(within(results, `${caseId}.json`), text, { mode: 0o600 });
  process.stdout.write(text);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Investigation failed");
  process.exitCode = 1;
});
