import { randomUUID } from "node:crypto";
import { mkdir, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { startBisect } from "./bisect.js";
import { git, lines } from "./command.js";
import { type History, HistoryError } from "./types.js";

export * from "./types.js";

/** HEAD must name an existing branch: `git bisect start` refuses any other symbolic ref. */
const BRANCH = "history";

// Highest-precedence attributes. `archive` must emit the committed bytes, so every conversion the
// target can request is off. working-tree-encoding has to be unspecified: Git rejects "false".
const ATTRIBUTES =
  "* -export-ignore -export-subst -text -ident -filter !eol !working-tree-encoding\n";

export interface OpenHistoryOptions {
  /** Local repository: bare, mirror or developer checkout. Only ever read. */
  source: string;
  /** Full commit IDs. */
  good: string;
  bad: string;
  /** Where to create the restricted repository. Must not exist or be empty. */
  dir: string;
  /** Cancels this call and any later operation on the returned history. */
  signal?: AbortSignal;
}

export async function openHistory(options: OpenHistoryOptions): Promise<History> {
  const { good, bad, signal } = options;
  signal?.throwIfAborted();
  for (const commit of [good, bad]) {
    if (!/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(commit)) {
      throw new HistoryError("missing_commit", `Not a full commit ID: ${commit}`);
    }
  }
  const source = await inspectSource(options.source, signal);
  const dir = await realTarget(resolve(options.dir));
  const inside = relative(source.root, dir);
  if (inside === "" || (inside !== ".." && !inside.startsWith(`..${sep}`))) {
    throw new Error("The restricted repository cannot be created inside the source");
  }

  const existed = await isEmptyDirectory(dir);
  await mkdir(dir, { recursive: true });
  try {
    const commits = await createRepository(dir, source, good, bad, signal);
    return history(dir, commits, signal);
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    if (existed) await mkdir(dir);
    throw error;
  }
}

interface Source {
  root: string;
  objects: string;
  objectFormat: string;
}

async function inspectSource(path: string, signal?: AbortSignal): Promise<Source> {
  const root = await realpath(path).catch((cause) => {
    throw new HistoryError("git_failed", "Source repository does not exist", { cause });
  });
  const query = ["--is-shallow-repository", "--show-object-format", "--path-format=absolute"];
  const { stdout } = await git(["rev-parse", ...query, "--git-path", "objects"], {
    cwd: root,
    // Do not pick up a repository that merely contains `source`.
    env: { GIT_CEILING_DIRECTORIES: dirname(root) },
    signal,
  });
  const [shallow, objectFormat = "", ...objects] = stdout.replace(/\n$/, "").split("\n");
  if (shallow !== "false") {
    throw new HistoryError("shallow_source", "Source repository is shallow");
  }
  return { root, objects: objects.join("\n"), objectFormat };
}

/** Resolves symlinks in the part of the path that already exists. */
async function realTarget(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return join(await realTarget(dirname(path)), basename(path));
  }
}

async function isEmptyDirectory(dir: string): Promise<boolean> {
  try {
    if ((await readdir(dir)).length > 0) throw new Error(`Directory is not empty: ${dir}`);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function createRepository(
  dir: string,
  source: Source,
  good: string,
  bad: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const init = ["init", "--quiet", "--bare", "--template=", `--initial-branch=${BRANCH}`];
  await git([...init, `--object-format=${source.objectFormat}`, dir], { cwd: dir, signal });
  await mkdir(join(dir, "info"), { recursive: true });
  await writeFile(join(dir, "info", "attributes"), ATTRIBUTES);

  // Borrowing the source's objects for these commands means its config, hooks, grafts, replace refs
  // and promisor remotes are never consulted. Quoting allows ":" in the path.
  const env = { GIT_DIR: dir, GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(source.objects) };
  const borrow = { cwd: dir, env, signal };

  const types = await git(["cat-file", "--batch-check=%(objecttype)"], {
    ...borrow,
    input: `${good}\n${bad}\n`,
  });
  const [goodType, badType] = lines(types.stdout);
  if (goodType !== "commit") throw new HistoryError("missing_commit", `No good commit: ${good}`);
  if (badType !== "commit") throw new HistoryError("missing_commit", `No bad commit: ${bad}`);

  const ancestry = ["merge-base", "--is-ancestor", good, bad];
  const { code } = await git(ancestry, { ...borrow, exitCodes: [0, 1] });
  if (code !== 0 || good === bad) {
    throw new HistoryError(
      "not_ancestor",
      "The good commit is not a proper ancestor of the bad one",
    );
  }

  const walk = ["rev-list", "--first-parent", "--parents", bad, `^${good}`];
  const line = lines((await git(walk, borrow)).stdout).map((entry) => entry.split(" "));
  // The walk stops at the first commit reachable from good, which is good only if it is on the line.
  if (line.at(-1)?.[1] !== good) {
    throw new HistoryError(
      "unsupported_history",
      "The good commit is not on the bad commit's first-parent line",
    );
  }

  const pack = ["pack-objects", "--quiet", "--revs", "--delta-base-offset"];
  await git([...pack, join(dir, "objects", "pack", "pack")], { ...borrow, input: `${bad}\n` });
  await git(["update-ref", `refs/heads/${BRANCH}`, bad], {
    cwd: dir,
    env: { GIT_DIR: dir },
    signal,
  });
  return [good, ...line.map(([commit]) => commit as string).reverse()];
}

function history(dir: string, commits: readonly string[], signal?: AbortSignal): History {
  const run = (args: readonly string[], exitCodes?: readonly number[]) =>
    git(args, { cwd: dir, env: { GIT_DIR: dir }, exitCodes, signal });
  let session = 0;

  return {
    dir,
    good: commits[0] as string,
    bad: commits.at(-1) as string,
    commits,

    async archive(commit, destination) {
      if (!commits.includes(commit)) {
        throw new HistoryError("missing_commit", `Commit is not in this history: ${commit}`);
      }
      const target = resolve(destination);
      const temporary = `${target}.${randomUUID()}.tmp`;
      try {
        await run(["archive", "--format=tar", `--output=${temporary}`, commit]);
        await rename(temporary, target);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    },

    async readFile(commit, path, maxBytes) {
      if (!commits.includes(commit)) {
        throw new HistoryError("missing_commit", `Commit is not in this history: ${commit}`);
      }
      const segments = path.split("/");
      if (
        path.length === 0 ||
        /[\\\0\n]/.test(path) ||
        segments.some((segment) => segment === "" || segment === "." || segment === "..")
      ) {
        throw new HistoryError("git_failed", `Unsafe repository path: ${JSON.stringify(path)}`);
      }
      const listing = (await run(["ls-tree", "-z", commit, "--", path])).stdout;
      const entries = listing.split("\0").filter(Boolean);
      const match = /^(\d{6}) (\w+) ([0-9a-f]{40,64})\t([^\0]*)$/.exec(entries[0] ?? "");
      if (entries.length !== 1 || !match || match[4] !== path) {
        throw new HistoryError("git_failed", `${path} is not a file in ${commit}`);
      }
      const [, mode, type, object] = match as unknown as [string, string, string, string];
      if (type !== "blob" || (mode !== "100644" && mode !== "100755")) {
        throw new HistoryError("git_failed", `${path} is not a regular file in ${commit}`);
      }
      const size = Number((await run(["cat-file", "-s", object])).stdout.trim());
      if (!(size <= maxBytes)) {
        throw new HistoryError("git_failed", `${path} is larger than ${maxBytes} bytes`);
      }
      return (await run(["cat-file", "blob", object])).stdout;
    },

    bisect(savedLog) {
      session += 1;
      const id = session;
      return startBisect({ dir, commits, run }, savedLog, () => {
        if (id !== session) throw new Error("This bisect was replaced by a newer one");
      });
    },
  };
}
