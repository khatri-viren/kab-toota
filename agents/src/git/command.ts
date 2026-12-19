import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { HistoryError } from "./types.js";

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

// Run Git from a fixed system location, never whatever `PATH` happens to find first.
const GIT_LOCATIONS = ["/usr/bin/git", "/usr/local/bin/git", "/opt/homebrew/bin/git"];
let executable: string | undefined;

export function gitExecutable(): string {
  executable ??= GIT_LOCATIONS.find((path) => existsSync(path));
  if (executable === undefined) {
    throw new HistoryError("git_failed", `Git not found in ${GIT_LOCATIONS.join(", ")}`);
  }
  return executable;
}

// Passed per command so that they outrank anything in the source repository's own config.
const CONFIG = [
  "core.hooksPath=/dev/null",
  "core.attributesFile=/dev/null",
  "core.fsmonitor=false",
  "core.commitGraph=false",
  "gc.auto=0",
  "maintenance.auto=false",
  "tar.umask=0022",
].flatMap((setting) => ["-c", setting]);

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
    // Git before 2.44 ignores GIT_NO_LAZY_FETCH. Nothing here needs a transport, so allow none.
    GIT_ALLOW_PROTOCOL: "none",
  };
  // DEVELOPER_DIR and TMPDIR are used by Apple's /usr/bin/git launcher.
  for (const name of ["PATH", "TMPDIR", "DEVELOPER_DIR"]) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return { ...env, ...extra };
}

export interface GitOptions {
  cwd: string;
  env?: Record<string, string>;
  input?: string;
  /** Exit codes returned to the caller instead of raising `git_failed`. Defaults to just 0. */
  exitCodes?: readonly number[];
  signal?: AbortSignal;
}

export interface GitResult {
  code: number;
  stdout: string;
}

/** Runs git without a shell. An abort rejects with the signal's reason once git has exited. */
export function git(args: readonly string[], options: GitOptions): Promise<GitResult> {
  const { cwd, env = {}, input = "", exitCodes = [0], signal } = options;
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = execFile(
      gitExecutable(),
      [...CONFIG, ...args],
      { cwd, env: gitEnvironment(env), maxBuffer: MAX_OUTPUT_BYTES, encoding: "utf8" },
      (error, stdout, stderr) => {
        signal?.removeEventListener("abort", abort);
        const code = error === null ? 0 : error.code;
        if (signal?.aborted) {
          reject(signal.reason);
        } else if (typeof code === "number" && exitCodes.includes(code)) {
          resolve({ code, stdout });
        } else {
          const detail = stderr.trim().slice(-500) || `exit ${code ?? error?.signal}`;
          reject(new HistoryError("git_failed", `git ${args[0]} failed: ${detail}`));
        }
      },
    );
    // execFile's own signal option settles before the process is gone, which would race cleanup.
    const abort = () => child.kill();
    signal?.addEventListener("abort", abort, { once: true });
    // Git may exit without reading its input; the exit code is what matters.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

export function lines(output: string): string[] {
  return output.split("\n").filter((line) => line !== "");
}
