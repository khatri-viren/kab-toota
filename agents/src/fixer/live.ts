/**
 * Live Fixer input bridge (INTEGRATION.md B1). Reads the two approved files for a repair from a
 * local bare mirror at the case's pinned `bad` commit and nothing else.
 *
 * The bytes come from a restricted history reopened with `openHistory`: Git ignores the mirror's
 * config, hooks, grafts and replace refs, and the pack holds only commits reachable from `bad`.
 * Git runs through the trusted `git()` helper (absolute executable, scrubbed environment, no
 * shell, no transport). No working checkout is touched and no manifest command is ever read.
 * Errors carry fixed messages and never echo paths, mirror locations or Git output.
 */
import { lstat, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { RegressionCase } from "../../../contracts/index.js";
import { git } from "../git/command.js";
import { HistoryError, openHistory } from "../git/index.js";
import type { RepairInput } from "./index.js";
import { approvedRepairPath } from "./paths.js";

export type LiveFixerErrorCode =
  | "invalid_input"
  | "invalid_path"
  | "missing_commit"
  | "bad_history"
  | "missing_file"
  | "unsafe_file"
  | "invalid_content"
  | "git_failed";

const MESSAGES: Record<LiveFixerErrorCode, string> = {
  invalid_input: "invalid repair files request: manifest or repository",
  invalid_path: "invalid repair files request: path is not approved",
  missing_commit: "repair files unavailable: pinned commit is not in the mirror",
  bad_history: "repair files unavailable: pinned history is unsupported",
  missing_file: "repair files unavailable: file is missing at the pinned commit",
  unsafe_file: "repair files unavailable: entry is not a regular file",
  invalid_content: "repair files unavailable: content is not acceptable text",
  git_failed: "repair files unavailable: Git could not read the mirror",
};

export class LiveFixerError extends Error {
  readonly code: LiveFixerErrorCode;

  constructor(code: LiveFixerErrorCode) {
    super(MESSAGES[code]);
    this.name = "LiveFixerError";
    this.code = code;
  }
}

/** Same ceiling the fixer enforces on each file. */
const MAX_FILE_BYTES = 24 * 1024;
/** Same ceiling the fixer enforces on the culprit's diff. */
const MAX_CULPRIT_DIFF_BYTES = 16 * 1024;
const MAX_REPRO_BYTES = 64 * 1024;
const SHA = /^[a-f0-9]{40}$/;
/** Regular, non-executable file. Symlinks (120000), submodules (160000) and trees never qualify. */
const REGULAR_MODE = "100644";

const BARE_ENV = { GIT_TERMINAL_PROMPT: "0" };

/** The mirror must be a bare repository, never a developer checkout or a remote location. */
async function requireBareMirror(repository: string, signal: AbortSignal): Promise<void> {
  let root: string;
  try {
    root = await realpath(repository);
  } catch {
    throw new LiveFixerError("invalid_input");
  }
  let answer: string;
  try {
    const result = await git(["rev-parse", "--is-bare-repository"], {
      cwd: root,
      env: { ...BARE_ENV, GIT_CEILING_DIRECTORIES: dirname(root) },
      signal,
    });
    answer = result.stdout.trim();
  } catch (error) {
    if (signal.aborted) throw error;
    throw new LiveFixerError("invalid_input");
  }
  if (answer !== "true") throw new LiveFixerError("invalid_input");
}

interface TreeEntry {
  mode: string;
  type: string;
  object: string;
}

async function readEntries(
  dir: string,
  bad: string,
  wanted: readonly string[],
  signal: AbortSignal,
): Promise<Map<string, TreeEntry>> {
  const { stdout } = await git(["ls-tree", "-z", "--full-tree", bad, "--", ...wanted], {
    cwd: dir,
    env: { GIT_DIR: dir },
    signal,
  });
  const entries = new Map<string, TreeEntry>();
  for (const record of stdout.split("\0")) {
    if (record === "") continue;
    const match = /^(\d{6}) (\w+) ([0-9a-f]{40})\t([\s\S]*)$/.exec(record);
    if (!match) throw new LiveFixerError("git_failed");
    entries.set(match[4] as string, {
      mode: match[1] as string,
      type: match[2] as string,
      object: match[3] as string,
    });
  }
  return entries;
}

async function readBlob(
  dir: string,
  entry: TreeEntry | undefined,
  signal: AbortSignal,
): Promise<string> {
  if (!entry) throw new LiveFixerError("missing_file");
  if (entry.mode !== REGULAR_MODE || entry.type !== "blob") throw new LiveFixerError("unsafe_file");
  const env = { GIT_DIR: dir };
  const size = await git(["cat-file", "--batch-check=%(objecttype) %(objectsize)"], {
    cwd: dir,
    env,
    input: `${entry.object}\n`,
    signal,
  });
  const [type, bytes] = size.stdout.trim().split(" ");
  const length = Number(bytes);
  if (type !== "blob" || !Number.isSafeInteger(length)) throw new LiveFixerError("git_failed");
  if (length === 0 || length > MAX_FILE_BYTES) throw new LiveFixerError("invalid_content");
  const { stdout } = await git(["cat-file", "blob", entry.object], { cwd: dir, env, signal });
  // stdout is decoded as UTF-8, so invalid bytes show up as U+FFFD or a different byte length.
  if (
    Buffer.byteLength(stdout, "utf8") !== length ||
    stdout.includes("\ufffd") ||
    stdout.includes("\0")
  ) {
    throw new LiveFixerError("invalid_content");
  }
  return stdout;
}

/**
 * Returns the approved source and test files exactly as committed at `manifest.bad`.
 *
 * `repository` is a local bare mirror path (not the manifest's remote URL, which is never used).
 * `paths` must satisfy the approved path policy; any other value is rejected before Git runs.
 * Content is only checked for being non-empty UTF-8 text of at most 24 KiB: `repairPrompt` still
 * applies its own line-ending, secret and control-character checks. Aborting rejects with the
 * signal's reason and removes the temporary restricted history.
 */
export async function loadRepairFiles(
  manifest: RegressionCase,
  repository: string,
  paths: { source: string; test: string },
  signal: AbortSignal,
): Promise<Pick<RepairInput, "source" | "test">> {
  signal.throwIfAborted();
  const parsed = RegressionCase.safeParse(manifest);
  if (!parsed.success || typeof repository !== "string" || repository === "") {
    throw new LiveFixerError("invalid_input");
  }
  if (repository.includes("\0")) throw new LiveFixerError("invalid_input");
  const { caseId, good, bad } = parsed.data;
  const request = paths as { source?: unknown; test?: unknown } | null;
  if (
    !request ||
    typeof request !== "object" ||
    Object.keys(request)
      .sort((a, b) => (a < b ? -1 : Number(a > b)))
      .join() !== "source,test"
  ) {
    throw new LiveFixerError("invalid_input");
  }
  const { source, test } = request;
  if (!approvedRepairPath(source, "src", caseId) || !approvedRepairPath(test, "tests", caseId)) {
    throw new LiveFixerError("invalid_path");
  }

  await requireBareMirror(repository, signal);
  const scratch = await mkdtemp(join(tmpdir(), "kab-repair-"));
  try {
    const history = await openHistory({
      source: repository,
      good,
      bad,
      dir: join(scratch, "h"),
      signal,
    });
    const entries = await readEntries(history.dir, bad, [source, test], signal);
    return {
      source: { path: source, content: await readBlob(history.dir, entries.get(source), signal) },
      test: { path: test, content: await readBlob(history.dir, entries.get(test), signal) },
    };
  } catch (error) {
    if (signal.aborted || error instanceof LiveFixerError) throw error;
    if (error instanceof HistoryError) {
      if (error.code === "missing_commit") throw new LiveFixerError("missing_commit");
      if (error.code === "not_ancestor" || error.code === "unsupported_history") {
        throw new LiveFixerError("bad_history");
      }
    }
    throw new LiveFixerError("git_failed");
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/**
 * The diff of the commit that introduced the regression (`parent` to `culprit`), read from the same
 * restricted history as the repair files: no mirror config, external diff drivers or text
 * conversion. Optional context, so it returns null when it is too large or cannot be read. Aborting
 * rejects with the signal's reason.
 */
export async function loadCulpritDiff(
  manifest: RegressionCase,
  repository: string,
  boundary: { culprit: string; parent: string },
  signal: AbortSignal,
): Promise<string | null> {
  signal.throwIfAborted();
  const parsed = RegressionCase.safeParse(manifest);
  const { culprit, parent } = boundary ?? {};
  if (
    !parsed.success ||
    typeof repository !== "string" ||
    repository === "" ||
    repository.includes("\0") ||
    typeof culprit !== "string" ||
    typeof parent !== "string" ||
    !SHA.test(culprit) ||
    !SHA.test(parent)
  ) {
    return null;
  }
  let scratch: string | undefined;
  try {
    await requireBareMirror(repository, signal);
    scratch = await mkdtemp(join(tmpdir(), "kab-culprit-"));
    const { good, bad } = parsed.data;
    const history = await openHistory({
      source: repository,
      good,
      bad,
      dir: join(scratch, "h"),
      signal,
    });
    const args = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames"];
    const { stdout } = await git([...args, parent, culprit, "--"], {
      cwd: history.dir,
      env: { GIT_DIR: history.dir },
      signal,
    });
    if (stdout === "" || Buffer.byteLength(stdout, "utf8") > MAX_CULPRIT_DIFF_BYTES) return null;
    return stdout;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true });
  }
}

/**
 * The leading comment block of the case's reviewed external repro file (the manifest's `/case/<file>`
 * argument), as a plain symptom note for the model. Returns null when there is none.
 */
export async function readSymptom(
  manifest: RegressionCase,
  caseDir: string | undefined,
): Promise<string | null> {
  const parsed = RegressionCase.safeParse(manifest);
  if (!parsed.success || typeof caseDir !== "string" || caseDir === "") return null;
  const names = parsed.data.repro
    .filter((arg) => arg.startsWith("/case/"))
    .map((arg) => arg.slice("/case/".length));
  const name = names[0];
  if (names.length !== 1 || !name || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(name)) return null;
  try {
    const path = join(caseDir, name);
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_REPRO_BYTES) return null;
    const note: string[] = [];
    for (const line of (await readFile(path, "utf8")).split("\n")) {
      const text = line.trim();
      if (text.startsWith("#!") && note.length === 0) continue;
      const match = /^(?:\/\/|#)\s?(.*)$/.exec(text);
      if (!match) break;
      note.push(match[1] as string);
    }
    const symptom = note.join("\n").trim();
    return symptom === "" ? null : symptom;
  } catch {
    return null;
  }
}
