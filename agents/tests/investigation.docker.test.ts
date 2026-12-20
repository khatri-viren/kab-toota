// The whole engine on real sandboxes, through the documented command. Run with KAB_DOCKER=1.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Investigation } from "../src/bisector/index.js";
import { createEvidenceStore } from "../src/execution/evidence.js";
import { createRepository } from "./support/repository.js";

const MAIN = resolve("dist/agents/src/investigator/main.js");
const SIGNATURE = "wrong total";
let root: string;

const files = {
  "build.mjs": `
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const source = readFileSync("src.mjs", "utf8");
if (source.includes("BROKEN BUILD")) throw new Error("cannot build: ${SIGNATURE}");
mkdirSync("out", { recursive: true });
writeFileSync("out/index.mjs", source);
`,
};
const correct: string = "export const total = (items) => items.reduce((a, b) => a + b, 0);\n";
const regressed: string = "export const total = (items) => items.reduce((a, b) => a + b);\n";
const repro = `
import { readFileSync } from "node:fs";
const { total } = await import("/work/out/index.mjs");
let result;
try { result = total([]); } catch { result = "an exception"; }
if (result !== 0) { console.error("${SIGNATURE}: " + result); process.exit(1); }
`;

/** `sources[i]` is src.mjs at commit i. */
function createCase(caseId: string, sources: string[]) {
  const commits = createRepository(
    join(root, caseId),
    sources.map((source, i) => ({ ...files, "src.mjs": `// ${i}\n${source}` })),
  );
  const cases = join(root, "cases");
  mkdirSync(join(cases, caseId), { recursive: true });
  writeFileSync(join(cases, caseId, "repro.mjs"), repro);
  writeFileSync(
    join(cases, `${caseId}.json`),
    JSON.stringify({
      schemaVersion: 1,
      caseId,
      repository: "fixture:totals",
      good: commits[0],
      bad: commits.at(-1),
      runtime: "node@24.8.0",
      build: ["node", "build.mjs"],
      repro: ["node", "/case/repro.mjs"],
      suite: ["node", "--check", "src.mjs"],
      failureSignature: SIGNATURE,
      timeoutMs: 30_000,
    }),
  );
  return commits;
}

/** Runs the command; kills it outright when a progress line satisfies `killAt`. */
function run(caseId: string, state: string, killAt?: (line: string, testing: number) => boolean) {
  const args = [MAIN, "run", caseId, "--run", "docker", "--repo", join(root, caseId)];
  // The command only accepts state and case folders inside its working directory.
  const child = spawn(process.execPath, [...args, "--cases", "cases", "--state", state], {
    cwd: root,
  });
  let stdout = "";
  let stderr = "";
  let testing = 0;
  let seen = 0;
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
    const complete = stderr.split("\n").slice(0, -1);
    for (const line of complete.slice(seen)) {
      if (line.includes(" Testing ")) testing++;
      if (killAt?.(line, testing)) child.kill("SIGKILL");
    }
    seen = complete.length;
  });
  return new Promise<{ signal: string | null; tested: string[]; investigation?: Investigation }>(
    (resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code, signal) => {
        if (code !== 0 && signal === null) return reject(new Error(stderr));
        resolve({
          signal,
          tested: [...stderr.matchAll(/([0-9a-f]{12}) is (?:good|bad|skip):/g)].map((m) => m[1]),
          investigation: signal === null ? JSON.parse(stdout) : undefined,
        });
      });
    },
  );
}

const containers = () =>
  execFileSync("docker", ["ps", "-aq", "--filter", "label=kab-toota.run=docker"], {
    encoding: "utf8",
  }).trim();

describe.skipIf(process.env.KAB_DOCKER !== "1")("engine on real sandboxes", () => {
  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "kab-e2e-")));
    execFileSync("npm", ["run", "build"], { stdio: "pipe" });
  }, 60_000);
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("names the commit that introduced a real failure", async () => {
    const sources = Array.from({ length: 10 }, (_, i) => (i < 6 ? correct : regressed));
    const commits = createCase("clear", sources);
    const { investigation } = await run("clear", "clear-state");
    expect(investigation?.result).toMatchObject({
      verdict: "identified",
      culprit: commits[6],
      parent: commits[5],
    });
    expect(readdirSync(join(root, "clear-state/sandbox/builds"))).toEqual([]);
  }, 120_000);

  it("skips broken builds and other exceptions, and lists what is left", async () => {
    const sources = Array.from({ length: 10 }, (_, i) => (i < 6 ? correct : regressed));
    sources[4] = "// BROKEN BUILD\n";
    sources[5] = "export const other = 1;\nthrow new TypeError('unrelated');\n";
    const commits = createCase("blocked", sources);
    const { investigation } = await run("blocked", "blocked-state");
    expect(investigation?.result).toMatchObject({ verdict: "ambiguous", culprit: null });
    expect(investigation?.result.candidates).toEqual(commits.slice(4, 7));
  }, 120_000);

  it("survives SIGKILL during a job and right after a saved probe", async () => {
    const sources = Array.from({ length: 12 }, (_, i) => (i < 7 ? correct : regressed));
    const commits = createCase("killed", sources);
    const reference = await run("killed", "reference");
    expect(reference.investigation?.result.culprit).toBe(commits[7]);

    // Equal execution records may hash to the same reference, depending on timings. Compare
    // verified commit/operation/outcome identities, not the number of distinct hashes.
    const savedEvidence = async (state: string, value?: Investigation) => {
      if (!value) throw new Error("Expected a completed investigation");
      const store = await createEvidenceStore(join(root, state, "sandbox", "evidence"));
      const records = await Promise.all(value.result.evidenceRefs.map((ref) => store.get(ref)));
      return new Set(
        records.map(({ commit, operation, exitCode }) => `${commit}:${operation}:${exitCode}`),
      );
    };
    const referenceEvidence = await savedEvidence("reference", reference.investigation);
    expect(referenceEvidence.size).toBeGreaterThan(0);

    const kills: [string, (line: string, testing: number) => boolean][] = [
      ["endpoint-build", (line, n) => n === 2 && line.includes("Running build")],
      ["probe-repro", (line, n) => n === 6 && line.includes("Running repro")],
      ["saved-probe", (line, n) => n === 5 && / is (good|bad|skip):/.test(line)],
    ];
    for (const [state, killAt] of kills) {
      const killed = await run("killed", state, killAt);
      expect(killed.signal).toBe("SIGKILL");
      const resumed = await run("killed", state);
      const strip = (value?: Investigation) => ({
        ...value?.result,
        durationMs: 0,
        evidenceRefs: [],
      });
      expect(strip(resumed.investigation)).toEqual(strip(reference.investigation));
      expect(await savedEvidence(state, resumed.investigation)).toEqual(referenceEvidence);
      expect([...killed.tested, ...resumed.tested]).toEqual(reference.tested);
      expect(containers()).toBe("");
    }
  }, 300_000);
});
