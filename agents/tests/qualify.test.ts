import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertPrivatePath,
  assessCandidate,
  type Candidate,
  type Evidence,
  summarize,
} from "../src/evaluation/qualify.js";
import { gitExecutable } from "../src/git/command.js";

const ID = "demo-case";
let root: string;
let commits: string[];
let side: string;
const mirrors = () => join(root, "mirrors");
const casesDir = () => join(root, "cases");

function run(cwd: string, ...args: string[]): string {
  return execFileSync(gitExecutable(), args, {
    cwd,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH ?? "",
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
      GIT_CONFIG_GLOBAL: "/dev/null",
    },
  }).trim();
}

function commit(work: string, name: string): string {
  writeFileSync(join(work, name), name);
  run(work, "add", "-A");
  run(work, "commit", "-q", "-m", name);
  return run(work, "rev-parse", "HEAD");
}

function writeCase(extra = "", id = ID, good = commits[0], bad = commits[8]): void {
  mkdirSync(join(casesDir(), id), { recursive: true });
  writeFileSync(
    join(casesDir(), `${id}.json`),
    JSON.stringify({
      schemaVersion: 1,
      caseId: id,
      repository: "https://example.com/demo.git",
      good,
      bad,
      runtime: "node@24.8.0",
      build: ["true"],
      repro: ["node", "/case/repro.mjs"],
      suite: ["true"],
      failureSignature: "REPRO_DEMO",
      timeoutMs: 60000,
    }),
  );
  writeFileSync(join(casesDir(), id, "repro.mjs"), `console.log("REPRO_DEMO"); ${extra}\n`);
  writeFileSync(join(casesDir(), id, "package.json"), "{}");
  writeFileSync(join(casesDir(), id, "package-lock.json"), "{}");
}

const base = (): Candidate => ({
  candidateId: ID,
  repository: "https://example.com/demo.git",
  license: "MIT",
  symptom: "Something is wrong",
  upstreamRef: "example/demo#4242",
  documentedBug: true,
  cpuOnly: true,
  deterministic: true,
  security: false,
  good: commits[0],
  bad: commits[8],
  label: {
    introducedBy: commits[5],
    parent: commits[4],
    source: "project_history",
    evidence: "Maintainer history",
  },
});

const runs = (commit: string, kind: Evidence["runs"][number]["kind"]) =>
  [1, 2].map(() => ({ commit, kind, durationMs: 9000 }));
const fullEvidence = (): Evidence => ({
  schemaVersion: 1,
  candidateId: ID,
  runs: [
    ...runs(commits[0], "pass"),
    ...runs(commits[8], "signature"),
    ...runs(commits[5], "signature"),
    ...runs(commits[4], "pass"),
  ],
  suite: { commit: commits[8], exitCode: 0, durationMs: 5000 },
  dependenciesReady: true,
  investigation: { verdict: "identified", culprit: commits[5], durationMs: 120000 },
});

const codes = async (candidate: Candidate, evidence?: Evidence) =>
  (
    await assessCandidate(candidate, { mirrorsDir: mirrors(), casesDir: casesDir(), evidence })
  ).findings.map((f) => `${f.severity}:${f.code}`);

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "qualify-"));
  const work = join(root, "work");
  mkdirSync(work);
  run(work, "init", "-q", "-b", "main");
  commits = [];
  for (let i = 0; i < 6; i++) commits.push(commit(work, `c${i}`));
  // A side branch merged in: its commit is reachable but not on the first-parent line.
  run(work, "checkout", "-q", "-b", "feature");
  side = commit(work, "side");
  run(work, "checkout", "-q", "main");
  commits.push(commit(work, "c6"));
  run(work, "merge", "-q", "--no-ff", "-m", "merge", "feature");
  commits.push(run(work, "rev-parse", "HEAD"));
  commits.push(commit(work, "c8"));
  mkdirSync(mirrors());
  run(root, "clone", "-q", "--bare", work, join(mirrors(), `${ID}.git`));
  writeCase();
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("screening", () => {
  it("passes a clean candidate to screened, not eligible", async () => {
    const result = await assessCandidate(base(), { mirrorsDir: mirrors(), casesDir: casesDir() });
    expect(result.stage).toBe("screened");
    expect(result.intervalSize).toBe(8);
    expect(result.findings.filter((f) => f.severity === "refuse")).toEqual([]);
  });

  it("keeps a lead without endpoints a lead", async () => {
    const lead = { ...base(), good: undefined, bad: undefined, label: undefined };
    const result = await assessCandidate(lead, { mirrorsDir: mirrors(), casesDir: casesDir() });
    expect(result.stage).toBe("lead");
    expect(result.findings.map((f) => f.code)).toContain("endpoints");
  });

  it("does not require a clone: a missing mirror is pending", async () => {
    const result = await assessCandidate(
      { ...base(), candidateId: "other-case", mirror: "absent.git" },
      { mirrorsDir: mirrors(), casesDir: casesDir() },
    );
    expect(result.stage).toBe("lead");
    expect(result.findings.map((f) => f.code)).toContain("mirror_missing");
  });

  it("refuses reversed and non-first-parent endpoints, and short intervals", async () => {
    expect(
      await codes({ ...base(), good: commits[8], bad: commits[0], label: undefined }),
    ).toContain("refuse:not_ancestor");
    expect(await codes({ ...base(), good: side, bad: commits[8], label: undefined })).toContain(
      "refuse:not_first_parent",
    );
    expect(
      await codes({ ...base(), good: commits[6], bad: commits[8], label: undefined }),
    ).toContain("refuse:interval_too_short");
  });

  it("refuses a label off the first-parent line or with the wrong parent", async () => {
    const off = { ...base().label, introducedBy: side } as NonNullable<Candidate["label"]>;
    expect(await codes({ ...base(), label: off })).toContain("refuse:label_outside_interval");
    const wrong = { ...base().label, parent: commits[2] } as NonNullable<Candidate["label"]>;
    expect(await codes({ ...base(), label: wrong })).toContain("refuse:label_parent_mismatch");
  });

  it("refuses by attribute: license, security, GPU, nondeterminism", async () => {
    const found = await codes({
      ...base(),
      license: "GPL-3.0",
      security: true,
      cpuOnly: false,
      deterministic: false,
    });
    expect(found).toEqual(
      expect.arrayContaining([
        "refuse:license_not_permissive",
        "refuse:security_regression",
        "refuse:not_cpu_only",
        "refuse:not_deterministic",
      ]),
    );
  });

  it("refuses case files that name a private ref or commit", async () => {
    writeCase("// see example/demo#4242");
    expect(await codes(base())).toContain("refuse:case_leak");
    writeCase(`// ${commits[5]}`);
    expect(await codes(base())).toContain("refuse:case_leak");
    writeCase();
    expect(await codes(base())).not.toContain("refuse:case_leak");
  });

  it("refuses a repro that cannot print the signature", async () => {
    writeCase();
    writeFileSync(join(casesDir(), ID, "repro.mjs"), "process.exit(1)\n");
    expect(await codes(base())).toContain("refuse:signature_not_in_repro");
    writeCase();
  });
});

describe("full qualification", () => {
  it("is eligible only with complete independent evidence", async () => {
    const result = await assessCandidate(base(), {
      mirrorsDir: mirrors(),
      casesDir: casesDir(),
      evidence: fullEvidence(),
    });
    expect(result.stage).toBe("eligible");
    expect(summarize([result]).eligible).toEqual([ID]);
  });

  it("stays screened while evidence is incomplete", async () => {
    const partial = { ...fullEvidence(), suite: undefined, dependenciesReady: undefined };
    const found = await codes(base(), partial);
    expect(found).toEqual(expect.arrayContaining(["pending:suite", "pending:dependencies"]));
    expect(found.some((code) => code.startsWith("refuse:"))).toBe(false);
  });

  it("refuses engine-sourced labels", async () => {
    const label = { ...base().label, source: "engine" } as NonNullable<Candidate["label"]>;
    expect(await codes({ ...base(), label }, fullEvidence())).toContain(
      "refuse:label_not_independent",
    );
  });

  it("refuses an endpoint whose latest runs are not clean, and warns about timeouts", async () => {
    const evidence = fullEvidence();
    evidence.runs.push({ commit: commits[0], kind: "timeout", durationMs: 60342 });
    const found = await codes(base(), evidence);
    expect(found).toContain("refuse:endpoint_not_clean");
    expect(found).toContain("warn:timeout_observed");
    // Two fresh clean runs after the timeout requalify the endpoint.
    evidence.runs.push(...runs(commits[0], "pass"));
    const again = await codes(base(), evidence);
    expect(again).not.toContain("refuse:endpoint_not_clean");
    expect(again).toContain("warn:timeout_observed");
  });

  it("refuses an unproven boundary, failing suite, bad dependencies and a disagreeing engine", async () => {
    const boundary = fullEvidence();
    boundary.runs = boundary.runs
      .filter((r) => r.commit !== commits[4])
      .concat(runs(commits[4], "signature"));
    expect(await codes(base(), boundary)).toContain("refuse:boundary_unproven");
    const suite = { ...fullEvidence(), suite: { commit: commits[8], exitCode: 1, durationMs: 1 } };
    expect(await codes(base(), suite)).toContain("refuse:suite_failed_at_bad");
    expect(await codes(base(), { ...fullEvidence(), dependenciesReady: false })).toContain(
      "refuse:deps_not_ready",
    );
    const wrong = {
      ...fullEvidence(),
      investigation: { verdict: "identified" as const, culprit: commits[3], durationMs: 1 },
    };
    expect(await codes(base(), wrong)).toContain("refuse:label_mismatch");
  });
});

describe("private paths", () => {
  it("refuses locations an agent can see and tracked repository files", async () => {
    const repo = join(root, "repo");
    mkdirSync(join(repo, "cases"), { recursive: true });
    mkdirSync(join(repo, "agents", "state"), { recursive: true });
    run(repo, "init", "-q");
    writeFileSync(join(repo, ".gitignore"), "/agents/state/\n");
    await expect(assertPrivatePath(join(repo, "cases", "registry.json"), repo)).rejects.toThrow(
      /agent-visible/,
    );
    await expect(assertPrivatePath(join(repo, "registry.json"), repo)).rejects.toThrow(
      /not ignored/,
    );
    await expect(
      assertPrivatePath(join(repo, "agents", "state", "registry.json"), repo),
    ).resolves.toBe(undefined);
    await expect(assertPrivatePath(join(root, "registry.json"), repo)).resolves.toBe(undefined);
    const visible = join(repo, "cases", "public.json");
    writeFileSync(visible, "{}");
    const alias = join(repo, "agents", "state", "alias.json");
    symlinkSync(visible, alias);
    await expect(assertPrivatePath(alias, repo)).rejects.toThrow(/regular file without aliases/);
  });
});
