// Offline batch screening and full qualification of candidate cases. Reads a private registry and
// private evidence; never runs target code, clones, or opens a network connection.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { id } from "../../../contracts/index.js";
import { within } from "../execution/files.js";
import { loadCases } from "./cases.js";
import {
  type Assessment,
  assertPrivatePath,
  assessCandidate,
  type Candidate,
  loadEvidence,
  loadRegistry,
  Registry,
  summarize,
} from "./qualify.js";

const USAGE = `Usage:
  node dist/agents/src/evaluation/qualify-main.js init [--from-cases]
  node dist/agents/src/evaluation/qualify-main.js import <leads.json>
  node dist/agents/src/evaluation/qualify-main.js screen [<candidateId>...]
  node dist/agents/src/evaluation/qualify-main.js qualify [<candidateId>...]
  node dist/agents/src/evaluation/qualify-main.js plan <candidateId>...
Options: --state <dir> (default agents/state, inside the working directory), --cases <dir>,
  --mirrors <dir> (default <state>/mirrors; may be a sibling checkout's mirrors, read only).
The registry is <state>/qualification/registry.json and evidence is
<state>/qualification/evidence/<candidateId>.json. Both stay private: outside Git and cases/.`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    state: { type: "string", default: "agents/state" },
    cases: { type: "string", default: "cases" },
    mirrors: { type: "string" },
    "from-cases": { type: "boolean", default: false },
  },
});

async function main(): Promise<number> {
  const [action, ...rest] = positionals;
  const state = within(process.cwd(), values.state);
  const registryFile = join(state, "qualification", "registry.json");
  const evidenceDir = join(state, "qualification", "evidence");
  const options = {
    casesDir: within(process.cwd(), values.cases),
    mirrorsDir: values.mirrors ?? join(state, "mirrors"),
  };

  if (action === "init" || action === "import") {
    mkdirSync(dirname(registryFile), { recursive: true, mode: 0o700 });
    await assertPrivatePath(registryFile, process.cwd());
    let existing: Candidate[] = [];
    try {
      existing = loadRegistry(registryFile).candidates;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const incoming: Candidate[] = [];
    if (action === "import") {
      if (rest.length !== 1) return usage();
      const raw: unknown = JSON.parse(readFileSync(rest[0] as string, "utf8"));
      incoming.push(...Registry.parse({ schemaVersion: 1, candidates: raw }).candidates);
    } else if (values["from-cases"]) {
      for (const item of loadCases(options.casesDir)) {
        incoming.push({
          candidateId: item.caseId,
          repository: item.repository,
          symptom: `Committed case ${item.caseId}`,
          documentedBug: true,
          cpuOnly: true,
          deterministic: true,
          security: false,
          good: item.good,
          bad: item.bad,
        });
      }
    }
    // Existing entries win: they may hold private labels and refs that a re-import lacks.
    const known = new Set(existing.map((item) => item.candidateId));
    const merged = [...existing, ...incoming.filter((item) => !known.has(item.candidateId))];
    writeFileSync(
      registryFile,
      `${JSON.stringify({ schemaVersion: 1, candidates: merged }, null, 2)}\n`,
      {
        mode: 0o600,
      },
    );
    console.log(
      JSON.stringify({ candidates: merged.length, added: merged.length - existing.length }),
    );
    return 0;
  }

  if (action !== "screen" && action !== "qualify" && action !== "plan") return usage();
  await assertPrivatePath(registryFile, process.cwd());
  const registry = loadRegistry(registryFile);
  const wanted = rest.map((value) => id.parse(value));
  const chosen = registry.candidates.filter(
    (item) => wanted.length === 0 || wanted.includes(item.candidateId),
  );
  if (wanted.some((name) => !chosen.some((item) => item.candidateId === name))) {
    console.error("Unknown candidate");
    return 2;
  }

  if (action === "plan") {
    // Printed for a person to run one at a time; this tool never starts Docker.
    for (const item of chosen) {
      const run = `${item.candidateId}-qual-01`;
      console.log(
        `node dist/agents/src/investigator/main.js prefetch ${item.candidateId} --run ${run}`,
      );
      console.log(`node dist/agents/src/investigator/main.js run ${item.candidateId} --run ${run}`);
    }
    return 0;
  }

  const results: Assessment[] = [];
  for (const item of chosen) {
    let evidence: ReturnType<typeof loadEvidence> | undefined;
    if (action === "qualify") {
      const file = join(evidenceDir, `${item.candidateId}.json`);
      if (readdirSafe(evidenceDir).includes(`${item.candidateId}.json`)) {
        await assertPrivatePath(file, process.cwd());
        evidence = loadEvidence(file);
      }
    }
    const assessment = await assessCandidate(item, { ...options, evidence });
    // A full qualification without evidence is only a screen.
    results.push(assessment);
  }
  // Codes and counts only: no upstream refs, commit IDs or labels leave the registry.
  console.log(
    JSON.stringify(
      {
        mode: action,
        summary: summarize(results),
        candidates: results.map((r) => ({
          candidateId: r.candidateId,
          stage: r.stage,
          interval: r.intervalSize,
          findings: r.findings.map((f) => `${f.severity}:${f.code}`),
        })),
      },
      null,
      2,
    ),
  );
  return results.some((r) => r.stage === "refused") ? 1 : 0;
}

function readdirSafe(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function usage(): number {
  console.error(USAGE);
  return 2;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);
