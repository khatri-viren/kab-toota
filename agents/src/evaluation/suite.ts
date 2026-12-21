import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import type { JobContext, RegressionCase } from "../../../contracts/index.js";
import type { DockerExecutor } from "../execution/executor.js";
import { within } from "../execution/files.js";
import { openHistory } from "../git/index.js";
import { assertPrivatePath } from "./qualify.js";

export interface SuiteQualificationOptions {
  manifest: RegressionCase;
  mirror: string;
  stateDir: string;
  repoRoot: string;
  context: JobContext;
  executor: Pick<DockerExecutor, "check" | "hasPrefetchedDependencies">;
}

/** Run the declared suite once at the reviewed bad endpoint and save only private minimal evidence. */
export async function qualifySuite(options: SuiteQualificationOptions) {
  const { manifest, mirror, stateDir, repoRoot, context, executor } = options;
  if (context.caseId !== manifest.caseId) throw new Error("Job context does not match case");
  if (!(await executor.hasPrefetchedDependencies(manifest))) {
    throw new Error("Suite qualification requires already-prefetched dependencies");
  }

  const qualificationDir = within(stateDir, "qualification");
  const evidenceFile = within(qualificationDir, `suite-${manifest.caseId}.json`);
  await mkdir(qualificationDir, { recursive: true, mode: 0o700 });
  await chmod(qualificationDir, 0o700);
  await assertPrivatePath(evidenceFile, repoRoot);
  const historyDir = within(qualificationDir, `.suite-history-${context.runId}`);
  await rm(historyDir, { recursive: true, force: true });
  try {
    const history = await openHistory({
      source: mirror,
      good: manifest.good,
      bad: manifest.bad,
      dir: historyDir,
      signal: context.signal,
    });
    const result = await executor.check(
      {
        manifest,
        commit: manifest.bad,
        operation: "suite",
        diffSha256: [],
        tree: (destination) => history.archive(manifest.bad, destination),
      },
      context,
    );
    const evidence = {
      commit: manifest.bad,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
    };
    await writeFile(evidenceFile, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
    await chmod(evidenceFile, 0o600);
    return evidence;
  } finally {
    await rm(historyDir, { recursive: true, force: true });
  }
}
