/**
 * Trusted live verification services for `runLiveVerified`.
 *
 * Everything here is controller-side bookkeeping over a local bare mirror. No target code is
 * checked out or run on this machine: candidate bytes are built inside a temporary bare repository
 * that only borrows the mirror's objects (so the mirror's config, hooks, grafts and replace refs are
 * never consulted), patches go in through `git apply --cached`, and the sandbox receives a
 * `git archive`. The two reviewed diffs may touch exactly the approved test and source files.
 * Errors carry fixed messages and never echo paths, Git output or diff text.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { id, RegressionCase } from "../../../contracts/index.js";
import {
  createStepExecutor,
  type StepExecute,
  type StepExecutorOptions,
} from "../execution/verification.js";
import { validRepairPaths } from "../fixer/paths.js";
import { git, gitExecutable } from "../git/command.js";
import {
  createTargetSubmission,
  pollTarget,
  type SubmissionConfig,
  SubmissionDenied,
  type TargetScanner,
  target,
} from "../integrations/sonar/index.js";
import type { VerificationServices } from "./verification.js";

/** Not a demo, fixture or sample id: `runLiveVerified` and the workflow reject those. */
export const LIVE_SERVICES_ID = "kab-toota-live-v1";

export type LiveServicesErrorCode =
  | "invalid_input"
  | "invalid_path"
  | "invalid_diff"
  | "missing_commit"
  | "digest_mismatch"
  | "git_failed";

const MESSAGES: Record<LiveServicesErrorCode, string> = {
  invalid_input: "live verification: invalid manifest, mirror or request",
  invalid_path: "live verification: path is not approved",
  invalid_diff: "live verification: diff is not acceptable for the approved files",
  missing_commit: "live verification: pinned commit is not in the mirror",
  digest_mismatch: "live verification: diffs do not match the proposal digest",
  git_failed: "live verification: Git could not prepare the source",
};

export class LiveServicesError extends Error {
  readonly code: LiveServicesErrorCode;

  constructor(code: LiveServicesErrorCode) {
    super(MESSAGES[code]);
    this.name = "LiveServicesError";
    this.code = code;
  }
}

/** The two files a repair may change, and nothing else. */
export interface ApprovedFiles {
  source: string;
  test: string;
}

/** Reviewed, per-case configuration. Nothing here comes from the model. */
export interface LiveCase extends ApprovedFiles {
  /** Approved, non-product analysis project that receives this case's candidate. */
  project: string;
  /** Reviewed command for the regression test; `{test}` is replaced by the approved test path. */
  testCommand: string[];
  /** Text a failing red run must print to count as the reported bug. */
  failureSignature: string;
  failureIds?: StepExecutorOptions["failureIds"];
}

/** The private unified diffs the Fixer proposed, as hashed into the proposal digest. */
export interface ProposalDiffs {
  test: string;
  implementation: string;
}

export interface LiveScanner {
  /** Trusted adapter. It holds the scanner credentials; nothing here sees them. */
  adapter: TargetScanner;
  config: SubmissionConfig;
  /**
   * The cases whose verified candidates may be scanned. Explicit and non-empty: a configured case
   * outside it never reaches the adapter, even when it shares the scanner's run. Each selected
   * case's `project` must be approved and every other case's must not be.
   */
  selected: readonly string[];
  /** Read-only token for polling the analysis. */
  token: string;
  /** Replaces `fetch` for offline tests. */
  request?: typeof fetch;
}

export interface SourceWriterOptions {
  /** The bare mirror for a case. Defaults to `agents/state/mirrors/<caseId>.git`. */
  mirror?: (item: RegressionCase) => string;
  /** Approved files for a case, or undefined when the case is not configured. */
  approved: (item: RegressionCase) => ApprovedFiles | undefined;
  /** Parent of the temporary repositories. Defaults to the system temporary directory. */
  tmpDir?: string;
}

export interface LiveServicesOptions {
  runId: string;
  /** Private directory shared with the Docker executor. */
  stateDir: string;
  caseFiles: StepExecutorOptions["caseFiles"];
  /** Every case that may be verified, keyed by case id. */
  cases: Readonly<Record<string, LiveCase>>;
  /**
   * The Fixer's diffs for a proposal digest (`plan` is only given the digest). They are checked
   * against it: a mismatch is an integration fault and throws.
   */
  diffs: (item: RegressionCase, digest: string) => ProposalDiffs | undefined;
  mirror?: SourceWriterOptions["mirror"];
  /** Without a scanner, lookup finds nothing and submit is absent, so cases end unverified. */
  scanner?: LiveScanner;
  tmpDir?: string;
  docker?: StepExecutorOptions["docker"];
  images?: StepExecutorOptions["images"];
  limits?: StepExecutorOptions["limits"];
}

// --- Git, synchronously: `plan` is synchronous. Same hardening as `git/command.ts`. ---

const CONFIG = [
  "core.hooksPath=/dev/null",
  "core.attributesFile=/dev/null",
  "core.fsmonitor=false",
  "core.commitGraph=false",
  "gc.auto=0",
  "maintenance.auto=false",
  "tar.umask=0022",
].flatMap((setting) => ["-c", setting]);

// `archive` must emit the committed bytes: every conversion the target can request is off.
const ATTRIBUTES =
  "* -export-ignore -export-subst -text -ident -filter !eol !working-tree-encoding\n";

const GIT_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const MAX_DIFF_BYTES = 128 * 1024;
const BRANCH = "history";
const SHA = /^[a-f0-9]{40}$/;
const DIGEST = /^[a-f0-9]{64}$/;

// Fixed identity and date make the candidate commit a pure function of the bad commit and diffs.
const COMMIT_ENV = {
  GIT_AUTHOR_NAME: "kab-toota",
  GIT_AUTHOR_EMAIL: "candidate@kab-toota.invalid",
  GIT_AUTHOR_DATE: "946684800 +0000",
  GIT_COMMITTER_NAME: "kab-toota",
  GIT_COMMITTER_EMAIL: "candidate@kab-toota.invalid",
  GIT_COMMITTER_DATE: "946684800 +0000",
};

function gitEnvironment(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {
    LC_ALL: "C",
    GIT_ATTR_NOSYSTEM: "1",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_NO_LAZY_FETCH: "1",
    GIT_ALLOW_PROTOCOL: "none",
  };
  for (const name of ["PATH", "TMPDIR", "DEVELOPER_DIR"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return { ...env, ...extra };
}

function gitSync(
  args: readonly string[],
  cwd: string,
  env: Record<string, string> = {},
  input?: string,
  failure: LiveServicesErrorCode = "git_failed",
): string {
  try {
    return execFileSync(gitExecutable(), [...CONFIG, ...args], {
      cwd,
      env: gitEnvironment(env),
      input,
      encoding: "utf8",
      maxBuffer: MAX_OUTPUT_BYTES,
      timeout: GIT_TIMEOUT_MS,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch {
    throw new LiveServicesError(failure);
  }
}

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/** The proposal digest the Verifier computes: SHA-256 of `[base, test hash, implementation hash]`. */
function digestOf(base: string, diffs: ProposalDiffs): string {
  return sha256(JSON.stringify([base, sha256(diffs.test), sha256(diffs.implementation)]));
}

/**
 * Only the Fixer's own format for exactly one existing file: three exact header lines for `path`,
 * then hunks. Renames, copies, mode changes, new or deleted files, binary patches and any second
 * file fail here, before Git sees the text. The resulting tree is checked again afterwards.
 */
function touchesOnly(diff: unknown, path: string): diff is string {
  if (typeof diff !== "string" || diff.length === 0 || !diff.endsWith("\n")) return false;
  if (Buffer.byteLength(diff, "utf8") > MAX_DIFF_BYTES) return false;
  if (diff.includes("\0") || diff.includes("\r")) return false;
  const rows = diff.slice(0, -1).split("\n");
  if (rows[0] !== `diff --git a/${path} b/${path}`) return false;
  if (rows[1] !== `--- a/${path}` || rows[2] !== `+++ b/${path}`) return false;
  if (!rows[3]?.startsWith("@@ ")) return false;
  return rows.slice(3).every((row) => row.startsWith("@@ ") || /^[ +-]/.test(row));
}

interface Mirror {
  objects: string;
}

/** The mirror must be a complete, local, bare SHA-1 repository. */
function inspectMirror(path: unknown): Mirror {
  if (typeof path !== "string" || path === "" || path.includes("\0")) {
    throw new LiveServicesError("invalid_input");
  }
  let root: string;
  try {
    root = realpathSync(path);
  } catch {
    throw new LiveServicesError("invalid_input");
  }
  const query = [
    "--is-bare-repository",
    "--is-shallow-repository",
    "--show-object-format",
    "--path-format=absolute",
    "--git-path",
    "objects",
  ];
  const out = gitSync(
    ["rev-parse", ...query],
    root,
    { GIT_CEILING_DIRECTORIES: dirname(root) },
    undefined,
    "invalid_input",
  );
  const [bare, shallow, format, ...objects] = out.replace(/\n$/, "").split("\n");
  if (bare !== "true" || shallow !== "false" || format !== "sha1" || objects.length === 0) {
    throw new LiveServicesError("invalid_input");
  }
  return { objects: objects.join("\n") };
}

interface Prepared {
  /** Temporary directory holding everything; the caller removes it. */
  dir: string;
  repo: string;
  env: Record<string, string>;
  /** `bad` itself for no diffs, else the deterministic candidate commit. */
  commit: string;
}

/**
 * Builds the commit for `bad` plus exactly `diffs` (none, the test, or the test then the source) in
 * a fresh temporary bare repository. On failure the directory is already gone.
 */
function prepare(
  settings: SourceWriterOptions,
  item: RegressionCase,
  diffs: readonly unknown[],
): Prepared {
  const parsed = RegressionCase.safeParse(item);
  if (!parsed.success) throw new LiveServicesError("invalid_input");
  const { bad } = parsed.data;
  const approved = settings.approved(parsed.data);
  if (!validRepairPaths(approved)) {
    throw new LiveServicesError("invalid_path");
  }
  if (!Array.isArray(diffs) || diffs.length > 2) throw new LiveServicesError("invalid_diff");
  const expected = [approved.test, approved.source].slice(0, diffs.length);
  expected.forEach((path, at) => {
    if (!touchesOnly(diffs[at], path)) throw new LiveServicesError("invalid_diff");
  });

  const mirror = inspectMirror((settings.mirror ?? defaultMirror)(parsed.data));
  const parent = settings.tmpDir ?? tmpdir();
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "kab-live-"));
  try {
    const repo = join(dir, "repo");
    const init = ["init", "--quiet", "--bare", "--template=", `--initial-branch=${BRANCH}`];
    gitSync([...init, "--object-format=sha1", repo], dir);
    mkdirSync(join(repo, "info"), { recursive: true });
    writeFileSync(join(repo, "info", "attributes"), ATTRIBUTES);
    // Borrowed objects: the mirror's own config, hooks, grafts and replace refs stay out of play.
    const env = {
      GIT_DIR: repo,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(mirror.objects),
      GIT_INDEX_FILE: join(dir, "index"),
    };
    const run = (args: string[], input?: string, failure?: LiveServicesErrorCode) =>
      gitSync(args, dir, env, input, failure);

    if (run(["cat-file", "-t", bad], undefined, "missing_commit").trim() !== "commit") {
      throw new LiveServicesError("missing_commit");
    }
    if (diffs.length === 0) return { dir, repo, env, commit: bad };

    run(["read-tree", bad]);
    for (const diff of diffs) {
      run(["apply", "--cached", "--whitespace=nowarn"], diff as string, "invalid_diff");
    }
    const tree = run(["write-tree"]).trim();
    const before = run(["rev-parse", `${bad}^{tree}`]).trim();
    const changes = run(["diff-tree", "-r", "--no-renames", "--no-abbrev", "--raw", before, tree])
      .split("\n")
      .filter((line) => line !== "");
    // Exactly the requested files, each modified in place, as regular non-executable files.
    const touched = changes.map((line) => {
      const match = /^:100644 100644 [0-9a-f]{40} [0-9a-f]{40} M\t(.+)$/.exec(line);
      return match?.[1];
    });
    const order = (a?: string, b?: string) => (a === b ? 0 : (a ?? "") < (b ?? "") ? -1 : 1);
    if ([...touched].sort(order).join("\n") !== [...expected].sort(order).join("\n")) {
      throw new LiveServicesError("invalid_diff");
    }
    const message = ["commit-tree", tree, "-p", bad, "-m", "kab-toota candidate"];
    const commit = gitSync(message, dir, { ...env, ...COMMIT_ENV }).trim();
    if (!SHA.test(commit)) throw new LiveServicesError("git_failed");
    return { dir, repo, env, commit };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function defaultMirror(item: RegressionCase): string {
  const dir = resolve("agents/state/mirrors", `${id.parse(item.caseId)}.git`);
  if (!lstatSync(dir).isDirectory()) throw new LiveServicesError("invalid_input");
  return dir;
}

/**
 * Trusted `source` writer for `createStepExecutor`: writes `git archive` of the step's pinned base
 * plus exactly the requested diffs (0, 1 or 2) to `destination`. A diff that touches anything but
 * the approved test (first) or source (second) file is refused and nothing is written.
 */
export function createSourceWriter(options: SourceWriterOptions): StepExecutorOptions["source"] {
  return async (item, step, destination) => {
    if (typeof destination !== "string" || destination === "") {
      throw new LiveServicesError("invalid_input");
    }
    if (typeof step !== "object" || step === null || step.base !== item.bad) {
      throw new LiveServicesError("invalid_input");
    }
    const prepared = prepare(options, item, step.diffs);
    try {
      const archive = ["archive", "--format=tar", `--output=${destination}`, prepared.commit];
      await git(archive, { cwd: prepared.dir, env: prepared.env });
    } finally {
      rmSync(prepared.dir, { recursive: true, force: true });
    }
  };
}

function checkCase(caseId: string, value: LiveCase): LiveCase {
  const project = target.shape.project;
  if (
    !id.safeParse(caseId).success ||
    !validRepairPaths(value) ||
    !project.safeParse(value.project).success
  ) {
    throw new Error(`Missing or unapproved live configuration for case ${caseId}`);
  }
  return value;
}

/**
 * The trusted `VerificationServices` for a real run. Without `scanner`, lookup returns null and
 * `submit` is absent, so a case that passed every test check still ends unverified, never ready.
 */
export function createLiveServices(options: LiveServicesOptions): VerificationServices {
  if (!options || typeof options.diffs !== "function") {
    throw new Error("Live services need a diffs lookup");
  }
  const entries = Object.entries(options.cases ?? {});
  if (entries.length === 0) throw new Error("Live services need at least one case");
  const cases = new Map(entries.map(([caseId, value]) => [caseId, checkCase(caseId, value)]));
  const approvedFor = (item: RegressionCase) =>
    typeof item?.caseId === "string" ? cases.get(item.caseId) : undefined;

  const scanner = options.scanner;
  const submission = scanner && createTargetSubmission(scanner.config, scanner.adapter);
  // Projects that selected cases may upload to. Empty without a scanner.
  const scanProjects = new Set<string>();
  // Every project a configured case verifies against, scanned or not.
  const knownProjects = new Set([...cases.values()].map((c) => c.project));
  if (scanner) {
    const approved = new Set(scanner.config.approvedProjects);
    const selected = Array.isArray(scanner.selected) ? scanner.selected : [];
    if (
      typeof scanner.token !== "string" ||
      selected.length === 0 ||
      new Set(selected).size !== selected.length ||
      selected.some((caseId) => !cases.has(caseId))
    ) {
      throw new Error("A scanner needs an explicit selection of configured cases");
    }
    for (const [caseId, value] of cases) {
      // Selected cases must route to an approved project; the others must not be able to.
      if (selected.includes(caseId) !== approved.has(value.project)) {
        throw new Error("Every selected case needs an approved scanner project, and no other");
      }
      if (selected.includes(caseId)) scanProjects.add(value.project);
    }
  }

  const settings: SourceWriterOptions = {
    mirror: options.mirror,
    approved: approvedFor,
    tmpDir: options.tmpDir,
  };
  const source = createSourceWriter(settings);
  const executors = new Map<string, StepExecute>(
    [...cases].map(([caseId, value]) => [
      caseId,
      createStepExecutor({
        runId: options.runId,
        stateDir: options.stateDir,
        caseFiles: options.caseFiles,
        source,
        testCommand: value.testCommand,
        failureSignature: value.failureSignature,
        failureIds: value.failureIds,
        docker: options.docker,
        images: options.images,
        limits: options.limits,
      }),
    ]),
  );

  const candidates = new Map<string, string | null>();
  const services: VerificationServices = {
    id: LIVE_SERVICES_ID,

    plan(item, digest) {
      const approved = approvedFor(item);
      if (!approved || !DIGEST.test(digest)) throw new LiveServicesError("invalid_input");
      const diffs = options.diffs(item, digest);
      if (
        !diffs ||
        typeof diffs.test !== "string" ||
        typeof diffs.implementation !== "string" ||
        digestOf(item.bad, diffs) !== digest
      ) {
        throw new LiveServicesError("digest_mismatch");
      }
      const key = `${item.caseId}:${digest}`;
      let candidate = candidates.get(key);
      if (candidate === undefined) {
        try {
          const prepared = prepare(settings, item, [diffs.test, diffs.implementation]);
          rmSync(prepared.dir, { recursive: true, force: true });
          candidate = prepared.commit;
        } catch (error) {
          // A diff outside the approved files cannot become a candidate; the case ends unverified.
          // Faults of this machine (mirror, Git) propagate so the run can be repaired and resumed.
          const refused =
            error instanceof LiveServicesError &&
            (error.code === "invalid_diff" || error.code === "invalid_path");
          if (!refused) throw error;
          candidate = null;
        }
        candidates.set(key, candidate);
      }
      return { source: approved.source, test: approved.test, project: approved.project, candidate };
    },

    async execute(item, request, context) {
      const approved = approvedFor(item);
      const execute = approved && executors.get(item.caseId);
      // Only the approved test file may be run as the new regression test.
      if (!approved || !execute || request?.testPath !== approved.test) {
        return { status: "error", evidenceRefs: [] };
      }
      return execute(item, request, context);
    },

    lookup: async (expected, context) => {
      if (!submission) return null;
      // A configured but unselected case has nothing to look up and never reaches the adapter.
      // A project nobody configured is outside the approval and is refused by the submission.
      if (!scanProjects.has(expected?.project) && knownProjects.has(expected?.project)) return null;
      return submission.lookup(expected, context);
    },

    poll: async (expected, saved, context) =>
      scanner && scanProjects.has(expected?.project)
        ? pollTarget(expected, saved, {
            token: scanner.token,
            deadlineMs: context.deadlineMs,
            signal: context.signal,
            request: scanner.request,
          })
        : null,
  };
  if (submission)
    services.submit = async (expected, key, context) => {
      // Only a selected case's project may be uploaded to; refused before the adapter is reached.
      if (!scanProjects.has(expected?.project)) throw new SubmissionDenied();
      return submission.submit(expected, key, context);
    };
  return services;
}
