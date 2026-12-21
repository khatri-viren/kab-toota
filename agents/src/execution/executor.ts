import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, realpath, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { type JobContext, RegressionCase } from "../../../contracts/index.js";
import { type ContainerResult, Docker, type Limits } from "./docker.js";
import { createEvidenceStore } from "./evidence.js";
import {
  atomicWrite,
  checkSourceTar,
  concatTars,
  exists,
  publish,
  sha256,
  snapshotCase,
  TAR_BLOCK,
  verifyCase,
} from "./files.js";
import { commitSha, digest, type Executor, SandboxError } from "./types.js";

/** Bump when a change to the sandbox could change what a job observes. */
const SANDBOX_FORMAT = 1;

/** Approved runtimes. References are pinned by digest and must already be present locally. */
export const DEFAULT_IMAGES: Readonly<Record<string, string>> = {
  "node@24.8.0": "node@sha256:3e843c608bb5232f39ecb2b25e41214b958b0795914707374c8acc28487dea17",
};

const MiB = 1024 * 1024;
export const DEFAULT_LIMITS: Readonly<Limits> = {
  cpus: 2,
  memoryBytes: 1024 * MiB,
  pids: 256,
  workBytes: 1024 * MiB,
  tmpBytes: 128 * MiB,
  outputBytes: MiB,
  archiveBytes: 1024 * MiB,
};

export interface DockerExecutorOptions {
  /** Private directory for evidence, build archives, dependencies and case snapshots. */
  stateDir: string;
  /** Writes the commit's complete tree to `destination` as a tar file. */
  source(manifest: RegressionCase, commit: string, destination: string): Promise<void>;
  /** Host directory holding the case's external repro files, mounted read-only at /case. */
  caseFiles?(manifest: RegressionCase): string | undefined;
  /** Approved runtimes, as digest-pinned references. Defaults to `DEFAULT_IMAGES`. */
  images?: Readonly<Record<string, string>>;
  limits?: Partial<Limits>;
  /** Docker client to run. */
  docker?: string;
}

export interface DependencyInput {
  /** Contents used when the case files do not include both of these. */
  packageJson?: string;
  packageLock?: string;
}

/** A patched tree to build and check, for the Verifier. */
export interface CheckJob {
  manifest: RegressionCase;
  /** The commit the tree was derived from. */
  commit: string;
  /** `test` runs `testCommand`; `repro` and `suite` run the manifest's commands. */
  operation: "test" | "repro" | "suite";
  testCommand?: readonly string[];
  /** Hashes of the diffs `tree` applies, in order, for the evidence. */
  diffSha256: readonly string[];
  /** Writes the complete tree to `destination` as a tar file. Its `SandboxError`s propagate. */
  tree(destination: string): Promise<void>;
}

export type CheckResult = Awaited<ReturnType<Executor["execute"]>> & { buildFailed: boolean };

export interface DockerExecutor extends Executor {
  /**
   * Builds a tree and, if that succeeds, runs one command in the same fresh sandbox, under the
   * same limits, deadline and evidence rules as `execute`. Nothing is saved but the evidence.
   */
  check(job: CheckJob, context: JobContext): Promise<CheckResult>;
  /**
   * Downloads a case's locked dependencies for its offline builds. The only step with network
   * access, for use in preflight. It changes the case's environment, so it comes before any build.
   */
  prefetchDependencies(
    manifest: RegressionCase,
    context: JobContext,
    input?: DependencyInput,
  ): Promise<{ digest: string; cached: boolean }>;
  /** Reports whether locked dependencies are already available without downloading anything. */
  hasPrefetchedDependencies(manifest: RegressionCase): Promise<boolean>;
  /**
   * Removes containers and temporary files left by a killed controller, and returns the number of
   * containers. Only call it once that controller is gone.
   */
  reapOrphans(runId: string): Promise<number>;
}

// Target commands arrive as positional arguments and are never part of this text. Setup errors
// exit before the ready line. `exec --` keeps shell builtins from being run as commands.
// `check` takes a marker, the build's argument count, the build and then the command; the build's
// first `count` arguments are selected by rotating them to the end of the subshell's arguments.
const JOB_SCRIPT = `
nonce=$1 mode=$2 blocks=$3
shift 3
if [ "$blocks" -gt 0 ]; then
  dd bs=${TAR_BLOCK} count="$blocks" iflag=fullblock 2>/dev/null |
    { tar -xof - && cat >/dev/null; } || exit 1
  rm -rf node_modules || exit 1
fi
tar -xof - || exit 1
printf '%s ready\\n' "$nonce" >&2
if [ "$mode" = check ]; then
  marker=$1 count=$2
  shift 2
  (n=$# i=0
  for arg in "$@"; do
    i=$((i + 1))
    if [ "$i" -le "$count" ]; then set -- "$@" "$arg"; fi
  done
  shift "$n"
  exec -- "$@") </dev/null >&2 || {
    status=$?
    printf '\\n%s build failed\\n' "$marker" >&2
    exit "$status"
  }
  shift "$count"
  exec -- "$@" </dev/null 2>&1
fi
if [ "$mode" != build ]; then exec -- "$@" </dev/null 2>&1; fi
(exec -- "$@") </dev/null >&2 || exit
tar -cf - . || { printf '\\n%s unsaved\\n' "$nonce" >&2; exit 125; }
`;

const PREFETCH_SCRIPT = `
nonce=$1
cp /input/package.json /input/package-lock.json . || exit 1
printf '%s ready\\n' "$nonce" >&2
npm ci --ignore-scripts --no-audit --no-fund </dev/null >&2 || exit
mkdir -p node_modules
tar -cf - node_modules || { printf '\\n%s unsaved\\n' "$nonce" >&2; exit 125; }
`;

const checkInput = z.object({
  command: z.array(z.string().min(1)).min(1),
  hashes: z.array(digest).max(2),
});

const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function checkRunId(runId: string): void {
  if (!RUN_ID.test(runId)) throw new SandboxError("invalid_input", "Invalid run ID");
}

function checkCommit(commit: string): void {
  if (!commitSha.safeParse(commit).success) {
    throw new SandboxError("invalid_input", "Invalid commit SHA");
  }
}

function checkManifest(manifest: RegressionCase): RegressionCase {
  const parsed = RegressionCase.safeParse(manifest);
  if (parsed.success) return parsed.data;
  throw new SandboxError("invalid_input", "Invalid case manifest", { cause: parsed.error });
}

export async function createDockerExecutor(
  options: DockerExecutorOptions,
): Promise<DockerExecutor> {
  const images = options.images ?? DEFAULT_IMAGES;
  const limits: Limits = { ...DEFAULT_LIMITS, ...options.limits };
  for (const [name, value] of Object.entries(limits)) {
    if (!(value > 0) || (name !== "cpus" && !Number.isSafeInteger(value))) {
      throw new Error(`Invalid sandbox limit ${name}`);
    }
  }

  await mkdir(options.stateDir, { recursive: true, mode: 0o700 });
  await chmod(options.stateDir, 0o700);
  const stateDir = await realpath(options.stateDir);
  // `docker --mount` takes comma-separated fields.
  if (/[,"\n]/.test(stateDir)) throw new Error("The state directory has unsupported characters");
  const inState = (name: string) => join(stateDir, name);
  for (const name of ["builds", "cases", "dependencies", "tmp"]) {
    await mkdir(inState(name), { recursive: true, mode: 0o700 });
  }
  const evidence = await createEvidenceStore(inState("evidence"));
  const docker = await Docker.connect(options.docker ?? "docker", inState("docker-config"));

  const imageIds = new Map<string, string>();
  const imageFor = async ({ runtime }: RegressionCase): Promise<string> => {
    const reference = Object.hasOwn(images, runtime) ? images[runtime] : undefined;
    if (!reference || !/@sha256:[a-f0-9]{64}$/.test(reference)) {
      throw new SandboxError("unsupported_runtime", `No pinned image is approved for ${runtime}`);
    }
    const imageId = imageIds.get(reference) ?? (await docker.imageId(reference));
    imageIds.set(reference, imageId);
    return imageId;
  };

  // Approved once per executor: later edits to the originals must not reach a running case.
  const snapshots = new Map<string, Promise<string>>();
  const snapshotFor = async (manifest: RegressionCase): Promise<string | null> => {
    const source = options.caseFiles?.(manifest);
    if (source === undefined) return null;
    const key = JSON.stringify([manifest.caseId, source]);
    let snapshot = snapshots.get(key);
    if (!snapshot) {
      snapshot = snapshotCase(source, inState("cases"), limits.archiveBytes);
      snapshots.set(key, snapshot);
      snapshot.catch(() => snapshots.delete(key));
    }
    return snapshot;
  };
  const caseDir = (snapshot: string) => join(inState("cases"), snapshot);

  const dependencyLink = (manifest: RegressionCase, image: string) =>
    join(inState("dependencies"), `${sha256(JSON.stringify([manifest.caseId, image]))}.link`);
  const dependencyTar = (key: string) => join(inState("dependencies"), `${key}.tar`);
  const dependenciesFor = async (manifest: RegressionCase, image: string) => {
    const link = dependencyLink(manifest, image);
    if (!(await exists(link))) return null;
    const key = await readFile(link, "utf8");
    if (!digest.safeParse(key).success || !(await exists(dependencyTar(key)))) {
      throw new SandboxError("invalid_input", "Prefetched dependencies are missing or corrupt");
    }
    return key;
  };

  const resolve = async (manifest: RegressionCase) => {
    const image = await imageFor(manifest);
    const snapshot = await snapshotFor(manifest);
    const dependencies = await dependenciesFor(manifest, image);
    const { runtime, build, repro, suite, timeoutMs } = manifest;
    const { cpus, memoryBytes, pids, workBytes, tmpBytes, outputBytes, archiveBytes } = limits;
    const environment = sha256(
      JSON.stringify([
        SANDBOX_FORMAT,
        ...[image, runtime, build, repro, suite, timeoutMs],
        [cpus, memoryBytes, pids, workBytes, tmpBytes, outputBytes, archiveBytes],
        ...[snapshot, dependencies],
      ]),
    );
    return { image, snapshot, dependencies, environment };
  };

  const buildDir = (manifest: RegressionCase, commit: string) =>
    join(inState("builds"), sha256(JSON.stringify([manifest.caseId, commit])));

  /** Gives `work` a private directory that `reapOrphans` can find if this process is killed. */
  const withTemporary = async <T>(runId: string, work: (dir: string) => Promise<T>): Promise<T> => {
    const dir = join(inState("tmp"), runId, randomBytes(8).toString("hex"));
    await mkdir(dir, { recursive: true, mode: 0o700 });
    try {
      return await work(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };

  /** Set when the job is already over, so that nothing is started for it. */
  const overdue = (context: JobContext): ContainerResult | undefined => {
    const cancelled = context.signal.aborted;
    if (!cancelled && context.deadlineMs - Date.now() > 0) return undefined;
    const ended = { exitCode: null, timedOut: !cancelled, cancelled, durationMs: 0 };
    return { ...ended, output: "", outputTruncated: false };
  };
  const timeLeft = (manifest: RegressionCase, context: JobContext) =>
    Math.max(1, Math.min(manifest.timeoutMs, context.deadlineMs - Date.now()));

  return {
    evidence,

    async environment(manifest) {
      return (await resolve(checkManifest(manifest))).environment;
    },

    async execute(job, context) {
      const manifest = checkManifest(job.manifest);
      const { commit, operation } = job;
      const { runId, signal } = context;
      checkCommit(commit);
      checkRunId(runId);
      const command = manifest[operation];
      const { image, snapshot, dependencies, environment } = await resolve(manifest);
      const archive = join(buildDir(manifest, commit), `${environment}.tar`);
      // Whatever happens next, an earlier build must not stand in for this one.
      if (operation === "build") await rm(archive, { force: true });

      const run = async (dir: string): Promise<ContainerResult> => {
        if (snapshot) await verifyCase(caseDir(snapshot), snapshot, limits.archiveBytes);
        const inputs = [archive];
        let blocks = 0;
        if (operation === "build") {
          const source = join(dir, "source.tar");
          try {
            await options.source(manifest, commit, source);
            await checkSourceTar(source, limits.archiveBytes);
          } catch (error) {
            if (error instanceof SandboxError) throw error;
            const message = "The source archive could not be created";
            // A problem on this machine, never evidence about the commit.
            throw new SandboxError("unavailable", message, { cause: error });
          }
          inputs[0] = source;
          if (dependencies) {
            blocks = Math.ceil((await stat(source)).size / TAR_BLOCK);
            inputs.push(dependencyTar(dependencies));
          }
        } else if (!(await exists(archive))) {
          throw new SandboxError("build_required", `${commit} has no successful build`);
        }

        const late = overdue(context);
        if (late) return late;
        const output = join(dir, "build.tar");
        const result = await docker.run({
          image,
          runId,
          caseId: manifest.caseId,
          limits,
          signal,
          mount: snapshot ? { source: caseDir(snapshot), target: "/case" } : undefined,
          script: JOB_SCRIPT,
          args: [operation, `${blocks}`, ...command],
          input: () => concatTars(inputs),
          saveTo: operation === "build" ? output : undefined,
          timeoutMs: timeLeft(manifest, context),
        });
        if (operation === "build" && result.exitCode === 0) {
          await mkdir(buildDir(manifest, commit), { recursive: true, mode: 0o700 });
          await publish(output, archive);
        }
        return result;
      };

      context.progress(`Running ${operation} at ${commit.slice(0, 12)}`);
      const result = overdue(context) ?? (await withTemporary(runId, run));
      const { exitCode, timedOut, cancelled, durationMs } = result;
      const outcome = {
        exitCode,
        timedOut,
        cancelled,
        durationMs,
        // Docker reports a signal inside the container only as exit code 128+n.
        signal: durationMs > 0 && (timedOut || cancelled) ? "SIGKILL" : null,
      };
      const ref = await evidence.put({
        schemaVersion: 1,
        caseId: manifest.caseId,
        commit,
        operation,
        command,
        environment,
        ...outcome,
        output: result.output,
        outputTruncated: result.outputTruncated,
      });
      return { ...outcome, evidenceRefs: [ref] };
    },

    async check(job, context) {
      const manifest = checkManifest(job.manifest);
      const { commit, operation } = job;
      const { runId, signal } = context;
      checkCommit(commit);
      checkRunId(runId);
      const command = operation === "test" ? job.testCommand : manifest[operation];
      const parsed = checkInput.safeParse({ command, hashes: job.diffSha256 });
      if (!parsed.success || !["test", "repro", "suite"].includes(operation)) {
        throw new SandboxError("invalid_input", "Invalid check", { cause: parsed.error });
      }
      const { image, snapshot, dependencies, environment } = await resolve(manifest);
      // Lets the script report a failed build apart from a failed command.
      const marker = randomBytes(16).toString("hex");
      const buildFailedLine = `\n${marker} build failed\n`;

      const run = async (dir: string): Promise<ContainerResult> => {
        if (snapshot) await verifyCase(caseDir(snapshot), snapshot, limits.archiveBytes);
        const tree = join(dir, "tree.tar");
        try {
          await job.tree(tree);
          await checkSourceTar(tree, limits.archiveBytes);
        } catch (error) {
          if (error instanceof SandboxError) throw error;
          throw new SandboxError("unavailable", "The tree could not be prepared", { cause: error });
        }
        const inputs = [tree];
        let blocks = 0;
        if (dependencies) {
          blocks = Math.ceil((await stat(tree)).size / TAR_BLOCK);
          inputs.push(dependencyTar(dependencies));
        }
        const late = overdue(context);
        if (late) return late;
        const { build } = manifest;
        return docker.run({
          ...{ image, runId, caseId: manifest.caseId, limits, signal },
          mount: snapshot ? { source: caseDir(snapshot), target: "/case" } : undefined,
          script: JOB_SCRIPT,
          args: ["check", `${blocks}`, marker, `${build.length}`, ...build, ...parsed.data.command],
          input: () => concatTars(inputs),
          timeoutMs: timeLeft(manifest, context),
        });
      };

      context.progress(`Checking ${operation} on a patched ${commit.slice(0, 12)}`);
      const result = overdue(context) ?? (await withTemporary(runId, run));
      const { exitCode, timedOut, cancelled, durationMs } = result;
      const at = result.output.lastIndexOf(buildFailedLine);
      const buildFailed = at >= 0 && exitCode !== 0;
      const output = buildFailed
        ? result.output.slice(0, at) + result.output.slice(at + buildFailedLine.length)
        : result.output;
      const outcome = {
        exitCode,
        timedOut,
        cancelled,
        durationMs,
        signal: durationMs > 0 && (timedOut || cancelled) ? "SIGKILL" : null,
      };
      const ref = await evidence.put({
        schemaVersion: 1,
        caseId: manifest.caseId,
        commit,
        operation,
        command: parsed.data.command,
        environment,
        diffSha256: parsed.data.hashes,
        buildFailed,
        ...outcome,
        output,
        outputTruncated: result.outputTruncated,
      });
      return { ...outcome, buildFailed, evidenceRefs: [ref] };
    },

    async discard(manifest, commit) {
      checkCommit(commit);
      await rm(buildDir(checkManifest(manifest), commit), { recursive: true, force: true });
    },

    async prefetchDependencies(candidate, context, input = {}) {
      const manifest = checkManifest(candidate);
      const { runId, signal } = context;
      checkRunId(runId);
      const image = await imageFor(manifest);
      const snapshot = await snapshotFor(manifest);
      const files = ["package.json", "package-lock.json"];
      let contents: (string | undefined)[] = [input.packageJson, input.packageLock];
      if (snapshot) {
        await verifyCase(caseDir(snapshot), snapshot, limits.archiveBytes);
        const paths = files.map((name) => join(caseDir(snapshot), name));
        if ((await Promise.all(paths.map(exists))).every(Boolean)) {
          contents = await Promise.all(paths.map((path) => readFile(path, "utf8")));
        }
      }
      if (contents.some((content) => content === undefined)) {
        throw new SandboxError("invalid_input", "package.json and package-lock.json are required");
      }

      const key = sha256(JSON.stringify([SANDBOX_FORMAT, image, ...contents]));
      const cached = await exists(dependencyTar(key));
      if (!cached) {
        await withTemporary(runId, async (dir) => {
          const mounted = join(dir, "input");
          await mkdir(mounted);
          await chmod(mounted, 0o755);
          for (const [index, name] of files.entries()) {
            await atomicWrite(join(mounted, name), contents[index] ?? "");
            await chmod(join(mounted, name), 0o444);
          }
          const output = join(dir, "node_modules.tar");
          context.progress(`Fetching dependencies for ${manifest.caseId}`);
          const result =
            overdue(context) ??
            (await docker.run({
              ...{ image, runId, caseId: manifest.caseId, limits, signal },
              mount: { source: mounted, target: "/input" },
              network: true,
              env: { npm_config_update_notifier: "false" },
              script: PREFETCH_SCRIPT,
              args: [],
              saveTo: output,
              timeoutMs: timeLeft(manifest, context),
            }));
          if (result.exitCode !== 0) {
            const reason = result.timedOut
              ? "timed out"
              : result.cancelled
                ? "cancelled"
                : "failed";
            const detail = result.output.trim().slice(-500);
            throw new SandboxError("setup_failed", `Dependency download ${reason}: ${detail}`);
          }
          await publish(output, dependencyTar(key));
        });
      }
      await atomicWrite(dependencyLink(manifest, image), key);
      return { digest: key, cached };
    },

    async hasPrefetchedDependencies(candidate) {
      const manifest = checkManifest(candidate);
      const image = await imageFor(manifest);
      return (await dependenciesFor(manifest, image)) !== null;
    },

    async reapOrphans(runId) {
      checkRunId(runId);
      const count = await docker.reapRun(runId);
      await rm(join(inState("tmp"), runId), { recursive: true, force: true });
      return count;
    },
  };
}
