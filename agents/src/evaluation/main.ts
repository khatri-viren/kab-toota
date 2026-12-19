// `freeze` fixes the investigation results of a run; only then can `score` open the answer key.

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

import { parseArgs } from "node:util";
import { z } from "zod";
import { InvestigationResult, id } from "../../../contracts/index.js";
import { within } from "../execution/files.js";
import { gitExecutable } from "../git/command.js";
import { freezePredictions, readFrozen } from "./freeze.js";
import { loadLabels } from "./labels.js";
import { score } from "./score.js";

const USAGE = `Usage:
  node dist/agents/src/evaluation/main.js freeze <runId> <file> [--state <dir>] [--demo <caseId>]...
  node dist/agents/src/evaluation/main.js score <file> <answerKey>
--state must be inside the working directory.`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    state: { type: "string", default: "agents/state" },
    demo: { type: "string", multiple: true, default: [] },
  },
});
const [action, first, second, ...extra] = positionals;

if (!first || !second || extra.length > 0 || (action !== "freeze" && action !== "score")) {
  console.error(USAGE);
  process.exitCode = 2;
} else if (action === "freeze") {
  const runId = id.parse(first);
  const dir = within(process.cwd(), values.state, "results", runId);
  const saved = z.strictObject({ reason: z.string(), result: InvestigationResult });
  const predictions = readdirSync(dir)
    .sort()
    .map((name) => {
      const { result } = saved.parse(JSON.parse(readFileSync(within(dir, name), "utf8")));
      // Investigation makes no model calls and attempts no repair.
      return { ...result, repair: null, costMicros: 0, demo: values.demo.includes(result.caseId) };
    });
  const executionSha = execFileSync(gitExecutable(), ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  console.log(freezePredictions(second, { runId, executionSha, predictions }));
} else {
  const frozen = readFrozen(first);
  const forbiddenRoots = ["cases", "runs", "reports", "contracts"];
  const labels = loadLabels(second, { frozen, forbiddenRoots });
  console.log(JSON.stringify(score(frozen, labels), null, 2));
}
