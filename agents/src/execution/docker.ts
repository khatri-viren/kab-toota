// The only code that talks to Docker. Every call is an argument array with an allowlisted
// environment, so neither shell text nor controller credentials can reach a container.

import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { OutputCapture } from "./output.js";
import { SandboxError } from "./types.js";

export interface Limits {
  cpus: number;
  memoryBytes: number;
  pids: number;
  /** Size of the in-memory /work and /tmp. Their contents also count towards `memoryBytes`. */
  workBytes: number;
  tmpBytes: number;
  outputBytes: number;
  /** Cap for each source, build and dependency archive, and for the external repro files. */
  archiveBytes: number;
}

export interface ContainerSpec {
  image: string;
  runId: string;
  caseId: string;
  limits: Limits;
  /** Host directory mounted read-only, the container's only view of the host. */
  mount?: { source: string; target: "/case" | "/input" };
  network?: true;
  /** Writable host directory for a trusted tool's own downloads, never for target code. */
  cache?: { source: string; target: "/cache" };
  env?: Record<string, string>;
  /**
   * Secret values given only to the Docker client process. The container argv names them
   * (`--env NAME`) without a value, so they never appear in a process listing.
   */
  secretEnv?: Record<string, string>;
  /**
   * Fixed shell text, run as `sh -c script sh nonce ...args`. It must print `<nonce> ready` on
   * stderr once its inputs are in place, and before any target code runs.
   */
  script: string;
  args: string[];
  input?: () => AsyncIterable<Buffer>;
  /** Host file that receives stdout. Without it, stdout is captured as output. */
  saveTo?: string;
  timeoutMs: number;
  signal: AbortSignal;
}

export interface ContainerResult {
  exitCode: number | null;
  timedOut: boolean;
  cancelled: boolean;
  durationMs: number;
  output: string;
  outputTruncated: boolean;
}

const CONTROL_TIMEOUT_MS = 30_000;
const REMOVE_TIMEOUT_MS = 60_000;
const PREAMBLE_BYTES = 65_536;
const LABEL = "kab-toota";
const SECRET_NAME = /^SONAR_[A-Z0-9_]{1,32}$/;

interface Control {
  code: number | null;
  stdout: string;
  stderr: string;
}

function unavailable(message: string, detail?: unknown): SandboxError {
  const text = typeof detail === "string" ? detail.trim().slice(-500) : "";
  return new SandboxError("unavailable", text ? `${message}: ${text}` : message, {
    cause: detail instanceof Error ? detail : undefined,
  });
}

function control(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<Control> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: CONTROL_TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    const stdout = new OutputCapture(PREAMBLE_BYTES);
    const stderr = new OutputCapture(PREAMBLE_BYTES);
    child.stdout.on("data", (chunk: Buffer) => stdout.write(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.write(chunk));
    child.on("error", (error) => reject(unavailable("Docker could not be started", error)));
    child.on("close", (code) => resolve({ code, stdout: stdout.text(), stderr: stderr.text() }));
  });
}

function pick(...names: string[]): NodeJS.ProcessEnv {
  return Object.fromEntries(
    names.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])),
  );
}

function containerArgs(name: string, nonce: string, spec: ContainerSpec): string[] {
  const { limits } = spec;
  const tmpfs = (path: string, size: number) =>
    `${path}:rw,exec,nosuid,nodev,size=${size},uid=1000,gid=1000,mode=0700`;
  const env = { HOME: "/tmp", CI: "1", NO_COLOR: "1", FORCE_COLOR: "0", ...spec.env };
  return [
    ...["run", "--rm", "-i", "--init", "--pull=never"],
    ...["--name", name],
    ...["--label", `${LABEL}.run=${spec.runId}`, "--label", `${LABEL}.case=${spec.caseId}`],
    ...["--network", spec.network ? "bridge" : "none"],
    "--read-only",
    ...["--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "1000:1000"],
    ...["--cpus", `${limits.cpus}`, "--pids-limit", `${limits.pids}`],
    ...["--memory", `${limits.memoryBytes}`, "--memory-swap", `${limits.memoryBytes}`],
    ...["--log-driver", "none"],
    ...["--tmpfs", tmpfs("/work", limits.workBytes), "--tmpfs", tmpfs("/tmp", limits.tmpBytes)],
    ...(spec.mount
      ? ["--mount", `type=bind,src=${spec.mount.source},dst=${spec.mount.target},readonly`]
      : []),
    ...(spec.cache
      ? ["--mount", `type=bind,src=${spec.cache.source},dst=${spec.cache.target}`]
      : []),
    ...Object.entries(env).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
    ...Object.keys(spec.secretEnv ?? {}).flatMap((key) => ["--env", key]),
    ...["--workdir", "/work", "--entrypoint", "/bin/sh", spec.image],
    ...["-c", spec.script, "sh", nonce, ...spec.args],
  ];
}

/** Splits setup messages from target output at the ready line, which target code cannot precede. */
function splitter(nonce: string, onOutput: (chunk: Buffer) => void) {
  const marker = Buffer.from(`${nonce} ready\n`);
  let pending: Buffer | undefined = Buffer.alloc(0);
  return {
    write(chunk: Buffer): void {
      if (!pending) {
        onOutput(chunk);
        return;
      }
      pending = Buffer.concat([pending, chunk]);
      const at = pending.indexOf(marker);
      if (at < 0) {
        pending = pending.subarray(-PREAMBLE_BYTES);
        return;
      }
      const rest = pending.subarray(at + marker.length);
      pending = undefined;
      onOutput(rest);
    },
    get preamble(): string | undefined {
      return pending?.toString();
    },
  };
}

function limiter(maxBytes: number, onExceeded: () => void): Transform {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      total += chunk.length;
      if (total <= maxBytes) return done(null, chunk);
      onExceeded();
      done();
    },
  });
}

export class Docker {
  readonly #command: string;
  readonly #env: NodeJS.ProcessEnv;

  private constructor(command: string, env: NodeJS.ProcessEnv) {
    this.#command = command;
    this.#env = env;
  }

  /** `configDir` is an empty private directory used in place of the user's Docker config. */
  static async connect(command: string, configDir: string): Promise<Docker> {
    const endpoint = await control(
      command,
      ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
      pick("PATH", "HOME", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG"),
    );
    const host = endpoint.stdout.trim();
    if (endpoint.code !== 0) throw unavailable("No Docker endpoint", endpoint.stderr);
    // Bind mounts are only meaningful on this machine.
    if (!host.startsWith("unix://")) throw unavailable("Docker must use a local socket");

    // The user's config can inject proxy settings, with credentials, into every container.
    await mkdir(configDir, { recursive: true, mode: 0o700 });
    const docker = new Docker(command, {
      ...pick("PATH"),
      HOME: configDir,
      DOCKER_CONFIG: configDir,
      DOCKER_HOST: host,
    });
    const server = await docker.#control("version", "--format", "{{.Server.Os}}");
    if (server.code !== 0) throw unavailable("Docker is not reachable", server.stderr);
    if (server.stdout.trim() !== "linux") throw unavailable("Docker must run Linux containers");
    return docker;
  }

  #control(...args: string[]): Promise<Control> {
    return control(this.#command, args, this.#env);
  }

  async imageId(reference: string): Promise<string> {
    const result = await this.#control("image", "inspect", "--format", "{{.Id}}", reference);
    const imageId = result.stdout.trim();
    if (result.code === 0 && /^sha256:[a-f0-9]{64}$/.test(imageId)) return imageId;
    if (/no such image/i.test(result.stderr)) {
      throw new SandboxError("unsupported_runtime", `Image ${reference} is not present locally`);
    }
    throw unavailable(`Image ${reference} could not be inspected`, result.stderr);
  }

  async #list(filter: string): Promise<string[]> {
    const result = await this.#control("ps", "-a", "-q", "--no-trunc", "--filter", filter);
    if (result.code !== 0) throw unavailable("Containers could not be listed", result.stderr);
    return result.stdout.split("\n").filter(Boolean);
  }

  /** Removes matching containers and waits until none is left. Returns how many there were. */
  async #removeAll(filter: string, settled = () => true): Promise<number> {
    const removed = new Set<string>();
    const giveUp = Date.now() + REMOVE_TIMEOUT_MS;
    let failure: unknown;
    while (Date.now() < giveUp) {
      try {
        // Read first: a client that has not exited could still create its container later.
        const final = settled();
        const ids = await this.#list(filter);
        if (final && ids.length === 0) return removed.size;
        for (const containerId of ids) removed.add(containerId);
        if (ids.length > 0) await this.#control("rm", "--force", "--volumes", ...ids);
      } catch (error) {
        failure = error;
      }
      await delay(50);
    }
    throw unavailable("Containers could not be confirmed removed", failure);
  }

  reapRun(runId: string): Promise<number> {
    return this.#removeAll(`label=${LABEL}.run=${runId}`);
  }

  /** Runs one container to completion. Returns only once the container no longer exists. */
  async run(spec: ContainerSpec): Promise<ContainerResult> {
    const secrets = Object.entries(spec.secretEnv ?? {});
    if (secrets.some(([key, value]) => !SECRET_NAME.test(key) || typeof value !== "string")) {
      throw new SandboxError("invalid_input", "Invalid secret environment");
    }
    const name = `${LABEL}-${randomBytes(12).toString("hex")}`;
    const nonce = randomBytes(16).toString("hex");
    const { saveTo, limits, signal } = spec;
    const capture = new OutputCapture(limits.outputBytes);
    const stderr = splitter(nonce, (chunk) => capture.write(chunk));

    const started = performance.now();
    const child: ChildProcess = spawn(this.#command, containerArgs(name, nonce, spec), {
      env: { ...this.#env, ...Object.fromEntries(secrets) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const { stdin, stdout } = child;
    if (!stdin || !stdout || !child.stderr) throw new Error("Docker pipes were not created");

    let closed = false;
    let spawnError: Error | undefined;
    let stop: "timedOut" | "cancelled" | "failed" | undefined;
    let failure: unknown;
    let removal: Promise<unknown> | undefined;

    const halt = (reason: NonNullable<typeof stop>, cause?: unknown) => {
      // A transfer can fail after the client has exited, and must still void the result.
      if (reason === "failed") failure ??= cause;
      if (stop || closed) return;
      stop = reason;
      // Killing the client would leave the container running, so remove the container.
      removal = this.#removeAll(`name=${name}`, () => closed).catch((error: unknown) => {
        child.kill("SIGKILL");
        throw error;
      });
      removal.catch(() => {});
    };

    const exited = new Promise<number | null>((resolve) => {
      child.on("error", (error) => {
        spawnError = error;
      });
      child.on("close", (code) => {
        closed = true;
        resolve(code);
      });
    });

    child.stderr.on("data", (chunk: Buffer) => stderr.write(chunk));
    const saved = saveTo
      ? pipeline(
          stdout,
          limiter(limits.archiveBytes, () => halt("failed", "Build archive is too large")),
          createWriteStream(saveTo, { flags: "wx", mode: 0o600 }),
        ).catch((error: unknown) => halt("failed", error))
      : stdout.on("data", (chunk: Buffer) => capture.write(chunk));

    // The container may exit without reading everything; its exit code tells what happened.
    const closedEarly = [
      "EPIPE",
      "ECONNRESET",
      "ERR_STREAM_PREMATURE_CLOSE",
      "ERR_STREAM_DESTROYED",
    ];
    stdin.on("error", () => {});
    const sent = pipeline(Readable.from(spec.input?.() ?? []), stdin).catch((error: unknown) => {
      if (!closedEarly.includes(`${(error as NodeJS.ErrnoException).code}`)) halt("failed", error);
    });

    const onAbort = () => halt("cancelled");
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
    const timer = setTimeout(() => halt("timedOut"), spec.timeoutMs);

    let code: number | null;
    try {
      code = await exited;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
    const durationMs = Math.round(performance.now() - started);
    stdin.destroy();
    await Promise.all([saved, sent]);
    if (removal) await removal;

    const output = capture.text();
    const result = { durationMs, output, outputTruncated: capture.truncated };
    if (stop === "timedOut" || stop === "cancelled") {
      const timedOut = stop === "timedOut";
      return { ...result, exitCode: null, timedOut, cancelled: !timedOut };
    }
    if (spawnError) throw unavailable("Docker could not be started", spawnError);
    if (failure !== undefined) {
      // Exceeding a limit is a property of the commit. Anything else, such as a full disk, is ours.
      if (typeof failure === "string") throw new SandboxError("setup_failed", failure);
      throw unavailable("Sandbox files could not be transferred", failure);
    }

    // Docker reports its own failures as 125. A target that exits 125 is refused as well.
    if (code === null || code === 125) {
      await this.#removeAll(`name=${name}`);
      if (code === 125 && output.endsWith(`${nonce} unsaved\n`)) {
        throw new SandboxError("setup_failed", "The sandbox could not save its result");
      }
      throw unavailable("Docker could not complete the job", stderr.preamble);
    }
    if (stderr.preamble !== undefined) {
      const detail = stderr.preamble.trim().slice(-500);
      throw new SandboxError("setup_failed", `The sandbox could not unpack its inputs: ${detail}`);
    }
    return { ...result, exitCode: code, timedOut: false, cancelled: false };
  }
}
