// Offline candidate registry and admission checks. A candidate is only a lead until its endpoints,
// case files, independent boundary label and repeated clean runs are all on record. Nothing here
// runs target code or touches the network; Docker evidence is recorded by other tools and read here.

import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { z } from "zod";
import { id, type RegressionCase } from "../../../contracts/index.js";
import { DEFAULT_IMAGES } from "../execution/executor.js";
import { git, lines } from "../git/command.js";
import { caseFilesDir, loadCase } from "./cases.js";

const sha = z.string().regex(/^[a-f0-9]{40}$/);
const text = z.string().trim().min(1).max(512);

/** Licenses accepted without a human decision. Anything else is refused until reviewed. */
export const PERMISSIVE_LICENSES = [
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "Unlicense",
] as const;

/** Observed minimum interval, docs/PLAN.md admission checklist. */
export const MIN_INTERVAL = 4;
/** Above this the interval is allowed but flagged: it sizes the investigation time. */
export const LONG_INTERVAL = 60;

export const Label = z.strictObject({
  introducedBy: sha,
  /** First parent of `introducedBy`. */
  parent: sha,
  fixedBy: sha.optional(),
  /** `engine` labels (our bisector or `git bisect`) are never independent. */
  source: z.enum(["project_history", "engine"]),
  evidence: text,
});
export type Label = z.infer<typeof Label>;

export const Candidate = z.strictObject({
  candidateId: id,
  repository: text,
  license: text.optional(),
  /** Symptom wording only: this may be copied into a case manifest. */
  symptom: text,
  /** Upstream issue or PR reference. Private: never copy into cases/. */
  upstreamRef: text.optional(),
  documentedBug: z.boolean().default(true),
  cpuOnly: z.boolean().default(true),
  deterministic: z.boolean().default(true),
  /** Security or vulnerability regressions are out of scope. */
  security: z.boolean().default(false),
  good: sha.optional(),
  bad: sha.optional(),
  /** Mirror directory name under the mirrors directory. Defaults to `<candidateId>.git`. */
  mirror: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
    .optional(),
  label: Label.optional(),
  notes: text.optional(),
});
export type Candidate = z.infer<typeof Candidate>;

export const Registry = z.strictObject({
  schemaVersion: z.literal(1),
  candidates: z.array(Candidate).superRefine((items, context) => {
    const seen = new Set<string>();
    for (const { candidateId } of items) {
      if (seen.has(candidateId)) context.addIssue(`Duplicate candidate ${candidateId}`);
      seen.add(candidateId);
    }
  }),
});
export type Registry = z.infer<typeof Registry>;

const Run = z.strictObject({
  commit: sha,
  kind: z.enum(["pass", "signature", "other_failure", "timeout", "build_failure"]),
  durationMs: z.int().nonnegative(),
});

/** Private measured evidence for one candidate, written from sandboxed runs. */
export const Evidence = z.strictObject({
  schemaVersion: z.literal(1),
  candidateId: id,
  /** Repro runs in clean containers, oldest first. */
  runs: z.array(Run),
  suite: z
    .strictObject({ commit: sha, exitCode: z.int(), durationMs: z.int().nonnegative() })
    .optional(),
  dependenciesReady: z.boolean().optional(),
  /** Result of our own investigation, compared against the label, never used to make it. */
  investigation: z
    .strictObject({
      verdict: z.enum(["identified", "ambiguous", "flaky", "invalid", "untestable"]),
      culprit: sha.nullable(),
      durationMs: z.int().nonnegative(),
    })
    .optional(),
});
export type Evidence = z.infer<typeof Evidence>;

export type Severity = "refuse" | "pending" | "warn";
export interface Finding {
  code: string;
  severity: Severity;
  detail: string;
}
export type Stage = "lead" | "screened" | "eligible" | "refused";
export interface Assessment {
  candidateId: string;
  stage: Stage;
  intervalSize: number | null;
  findings: Finding[];
}

export interface AssessOptions {
  mirrorsDir: string;
  casesDir: string;
  /** Present only for a full qualification. */
  evidence?: Evidence;
}

export function loadRegistry(file: string): Registry {
  return Registry.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function loadEvidence(file: string): Evidence {
  return Evidence.parse(JSON.parse(readFileSync(file, "utf8")));
}

/**
 * Refuse a registry or evidence location the agent, dashboard or Git could see: inside an
 * agent-visible directory, or inside the repository without being ignored.
 */
export async function assertPrivatePath(
  file: string,
  repoRoot: string,
  visible: readonly string[] = ["cases", "runs", "reports", "contracts", "web"],
): Promise<void> {
  const target = join(realpathSync.native(dirname(file)), basename(file));
  const existing = lstatSync(target, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || existing.nlink !== 1)) {
    throw new Error("A private file must be a regular file without aliases");
  }
  const root = realpathSync.native(repoRoot);
  for (const name of visible) {
    let dir: string;
    try {
      dir = realpathSync.native(join(root, name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    if (isInside(dir, target)) throw new Error(`Private file is inside agent-visible ${name}/`);
  }
  if (!isInside(root, target)) return;
  const { code } = await git(["check-ignore", "-q", "--", target], {
    cwd: root,
    exitCodes: [0, 1],
  });
  if (code !== 0) throw new Error("Private file is inside the repository and not ignored by Git");
}

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

const add = (list: Finding[], severity: Severity, code: string, detail: string) =>
  list.push({ code, severity, detail });

/** Assess one candidate. Screening is git-only and read-only; evidence adds the full gate. */
export async function assessCandidate(
  candidate: Candidate,
  options: AssessOptions,
): Promise<Assessment> {
  const findings: Finding[] = [];
  const { good, bad } = candidate;
  let intervalSize: number | null = null;
  let gitChecked = false;

  if (candidate.license === undefined) add(findings, "pending", "license", "License not recorded");
  else if (!(PERMISSIVE_LICENSES as readonly string[]).includes(candidate.license))
    add(findings, "refuse", "license_not_permissive", candidate.license);
  if (!candidate.documentedBug) add(findings, "refuse", "not_documented_bug", "Not a bug");
  if (!candidate.cpuOnly) add(findings, "refuse", "not_cpu_only", "Needs a GPU or browser");
  if (!candidate.deterministic) add(findings, "refuse", "not_deterministic", "Nondeterministic");
  if (candidate.security) add(findings, "refuse", "security_regression", "Out of scope");

  if (good === undefined || bad === undefined) {
    add(findings, "pending", "endpoints", "Good and bad commits not chosen");
  } else if (good === bad) {
    add(findings, "refuse", "not_ancestor", "Good and bad are the same commit");
  } else {
    const result = await checkHistory(candidate, good, bad, options.mirrorsDir, findings);
    gitChecked = result.checked;
    intervalSize = result.interval;
  }

  const hasCaseFiles = checkCaseFiles(candidate, options.casesDir, findings);
  if (options.evidence) checkEvidence(candidate, options.evidence, hasCaseFiles, findings);
  return {
    candidateId: candidate.candidateId,
    stage: stageOf(findings, gitChecked, options),
    intervalSize,
    findings,
  };
}

function stageOf(findings: Finding[], gitChecked: boolean, options: AssessOptions): Stage {
  if (findings.some((f) => f.severity === "refuse")) return "refused";
  if (!gitChecked) return "lead";
  if (!options.evidence) return "screened";
  return findings.some((f) => f.severity === "pending") ? "screened" : "eligible";
}

async function checkHistory(
  candidate: Candidate,
  good: string,
  bad: string,
  mirrorsDir: string,
  findings: Finding[],
): Promise<{ checked: boolean; interval: number | null }> {
  const dir = join(mirrorsDir, candidate.mirror ?? `${candidate.candidateId}.git`);
  if (lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() !== true) {
    add(findings, "pending", "mirror_missing", "No local full mirror; clone needs approval");
    return { checked: false, interval: null };
  }
  const run = (args: string[], input = "", exitCodes: number[] = [0]) =>
    git(args, { cwd: dir, env: { GIT_DIR: dir }, input, exitCodes });
  const shallow = (await run(["rev-parse", "--is-shallow-repository"])).stdout.trim();
  if (shallow !== "false") {
    add(findings, "refuse", "mirror_shallow", "Mirror must be a full clone");
    return { checked: false, interval: null };
  }
  const wanted = [good, bad, candidate.label?.introducedBy, candidate.label?.parent].filter(
    (value): value is string => value !== undefined,
  );
  const types = lines(
    (await run(["cat-file", "--batch-check=%(objecttype)"], `${wanted.join("\n")}\n`)).stdout,
  );
  if (types[0] !== "commit" || types[1] !== "commit") {
    add(findings, "refuse", "commit_missing", "Good or bad is not a commit in the mirror");
    return { checked: false, interval: null };
  }
  if (types.slice(2).some((type) => type !== "commit")) {
    add(findings, "refuse", "label_commit_missing", "A label commit is not in the mirror");
  }
  const ancestor = await run(["merge-base", "--is-ancestor", good, bad], "", [0, 1]);
  if (ancestor.code !== 0) {
    add(findings, "refuse", "not_ancestor", "Good is not an ancestor of bad");
    return { checked: true, interval: null };
  }
  const walk = lines(
    (await run(["rev-list", "--first-parent", "--parents", bad, `^${good}`])).stdout,
  ).map((line) => line.split(" "));
  if (walk.at(-1)?.[1] !== good) {
    add(findings, "refuse", "not_first_parent", "Good is not on bad's first-parent line");
    return { checked: true, interval: null };
  }
  const interval = walk.length;
  if (interval < MIN_INTERVAL)
    add(findings, "refuse", "interval_too_short", `${interval} < ${MIN_INTERVAL}`);
  else if (interval > LONG_INTERVAL)
    add(findings, "warn", "interval_long", `${interval} first-parent commits`);
  const { label } = candidate;
  if (label && types.slice(2).every((type) => type === "commit")) {
    const entry = walk.find(([commit]) => commit === label.introducedBy);
    if (!entry) add(findings, "refuse", "label_outside_interval", "Off the first-parent line");
    else if (entry[1] !== label.parent)
      add(findings, "refuse", "label_parent_mismatch", "Recorded parent is not the first parent");
  }
  return { checked: true, interval };
}

// A manifest or repro that names a private reference would hand the answer to the agent.
function privateTokens(candidate: Candidate): string[] {
  const tokens: string[] = [];
  const { upstreamRef, label } = candidate;
  if (upstreamRef) tokens.push(upstreamRef);
  for (const commit of [label?.introducedBy, label?.parent, label?.fixedBy]) {
    if (commit) tokens.push(commit, commit.slice(0, 12));
  }
  return tokens;
}

function leaksNumber(content: string, ref: string | undefined): boolean {
  for (const [, number] of ref?.matchAll(/(\d{3,})/g) ?? []) {
    if (new RegExp(`(#|/issues/|/pull/|/commit/)${number}\\b`).test(content)) return true;
  }
  return false;
}

function* caseTextFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* caseTextFiles(path);
    else if (entry.isFile() && lstatSync(path).size <= 2 * 1024 * 1024) yield path;
  }
}

function checkCaseFiles(candidate: Candidate, casesDir: string, findings: Finding[]): boolean {
  const manifestPath = join(casesDir, `${candidate.candidateId}.json`);
  if (lstatSync(manifestPath, { throwIfNoEntry: false }) === undefined) {
    add(findings, "pending", "case_files", "No case manifest prepared");
    return false;
  }
  let manifest: RegressionCase;
  try {
    manifest = loadCase(casesDir, candidate.candidateId);
  } catch (error) {
    add(findings, "refuse", "manifest_invalid", (error as Error).message.slice(0, 200));
    return false;
  }
  if (manifest.repository !== candidate.repository)
    add(findings, "refuse", "manifest_mismatch", "repository");
  if (candidate.good && manifest.good !== candidate.good)
    add(findings, "refuse", "manifest_mismatch", "good");
  if (candidate.bad && manifest.bad !== candidate.bad)
    add(findings, "refuse", "manifest_mismatch", "bad");
  if (!(manifest.runtime in DEFAULT_IMAGES))
    add(findings, "refuse", "runtime_unapproved", manifest.runtime);

  const dir = caseFilesDir(casesDir, candidate.candidateId);
  const repro = manifest.repro.find((part) => part.startsWith("/case/"))?.slice("/case/".length);
  if (!dir || !repro) {
    add(findings, "refuse", "repro_missing", "Repro must be an external file under /case");
    return true;
  }
  const names = readdirSync(dir);
  if (!names.includes(repro)) add(findings, "refuse", "repro_missing", repro);
  else if (!readFileSync(join(dir, repro), "utf8").includes(manifest.failureSignature))
    add(findings, "refuse", "signature_not_in_repro", "Repro cannot print the signature");
  for (const name of ["package.json", "package-lock.json"]) {
    if (!names.includes(name)) add(findings, "refuse", "lockfile_missing", name);
  }
  const tokens = privateTokens(candidate);
  const scanned = [
    JSON.stringify(manifest),
    ...[...caseTextFiles(dir)].map((p) => readFileSync(p, "utf8")),
  ];
  if (
    scanned.some(
      (body) => tokens.some((t) => body.includes(t)) || leaksNumber(body, candidate.upstreamRef),
    )
  ) {
    add(findings, "refuse", "case_leak", "A private reference appears in case files");
  }
  return true;
}

function tail(evidence: Evidence, commit: string, count = 2) {
  return evidence.runs.filter((run) => run.commit === commit).slice(-count);
}

function checkEndpoint(
  evidence: Evidence,
  commit: string,
  kind: "pass" | "signature",
  name: string,
  findings: Finding[],
): void {
  const recent = tail(evidence, commit);
  if (recent.length < 2) add(findings, "pending", "endpoint_runs", `${name} needs two clean runs`);
  else if (recent.some((run) => run.kind !== kind))
    add(
      findings,
      "refuse",
      "endpoint_not_clean",
      `${name}: ${recent.map((r) => r.kind).join(", ")}`,
    );
}

function checkEvidence(
  candidate: Candidate,
  evidence: Evidence,
  hasCaseFiles: boolean,
  findings: Finding[],
): void {
  if (evidence.candidateId !== candidate.candidateId)
    add(findings, "refuse", "evidence_mismatch", "Evidence is for another candidate");
  const { good, bad, label } = candidate;
  if (!hasCaseFiles || good === undefined || bad === undefined) return;
  checkEndpoint(evidence, good, "pass", "good", findings);
  checkEndpoint(evidence, bad, "signature", "bad", findings);

  if (!label) add(findings, "pending", "label", "No independent boundary label");
  else if (label.source !== "project_history")
    add(findings, "refuse", "label_not_independent", "Label must come from project history");
  else {
    checkBoundary(evidence, label, findings);
    const result = evidence.investigation;
    if (result?.verdict === "flaky") add(findings, "refuse", "flaky_observed", "Verdict flaky");
    else if (result && result.verdict !== "identified")
      add(findings, "refuse", "investigation_not_identified", result.verdict);
    else if (result && result.culprit !== label.introducedBy)
      add(findings, "refuse", "label_mismatch", "Investigation disagrees with the label");
  }
  if (!evidence.investigation) add(findings, "pending", "timing", "No investigation timing");

  if (!evidence.suite) add(findings, "pending", "suite", "Suite not run at bad");
  else if (evidence.suite.commit !== bad || evidence.suite.exitCode !== 0)
    add(findings, "refuse", "suite_failed_at_bad", `exit ${evidence.suite.exitCode}`);
  if (evidence.dependenciesReady === undefined)
    add(findings, "pending", "dependencies", "Dependency prefetch not recorded");
  else if (!evidence.dependenciesReady)
    add(findings, "refuse", "deps_not_ready", "Prefetch failed");

  const timeouts = evidence.runs.filter((run) => run.kind === "timeout");
  if (timeouts.length > 0)
    add(findings, "warn", "timeout_observed", "Requalify with two fresh clean runs per endpoint");
  const slowest = Math.max(0, ...evidence.runs.map((run) => run.durationMs));
  add(findings, "warn", "slowest_run_ms", String(slowest));
}

function checkBoundary(evidence: Evidence, label: Label, findings: Finding[]): void {
  const first = tail(evidence, label.introducedBy);
  const second = tail(evidence, label.parent);
  if (first.length < 2 || second.length < 2) {
    add(findings, "pending", "boundary_runs", "Label commit and parent need two runs each");
  } else if (first.some((r) => r.kind !== "signature") || second.some((r) => r.kind !== "pass")) {
    add(
      findings,
      "refuse",
      "boundary_unproven",
      "Label commit must fail and its parent pass, twice",
    );
  }
}

/** Findings that block, safe to print: codes and counts only, never refs or commit IDs. */
export function summarize(assessments: readonly Assessment[]): Record<Stage, string[]> {
  const grouped: Record<Stage, string[]> = { lead: [], screened: [], eligible: [], refused: [] };
  for (const item of assessments) grouped[item.stage].push(item.candidateId);
  return grouped;
}
