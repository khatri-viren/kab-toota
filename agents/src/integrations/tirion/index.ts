/**
 * Narrow headless Tirion adapter for the Fixer (docs/PLAN.md §11).
 *
 * Runs `tirion --mode ask --prompt ... --format result-json` once inside an already isolated,
 * trusted demo workspace and returns the model's answer as TEXT (a patch proposal). It never edits
 * or applies anything, never retries, never uses a shell and fails closed on every surprise.
 */
import { spawn } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import type { Readable } from "node:stream";

export const TIRION_TRANSIENT_EXIT_CODE = 75;
export const TIRION_TIMEOUT_EXIT_CODE = 143;
/** Plan §11: at most 15 minutes per Tirion call. */
export const MAX_TIMEOUT_SECONDS = 15 * 60;
export const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024;
export const MAX_PROMPT_BYTES = 256 * 1024;
const DEFAULT_KILL_GRACE_MS = 10_000;

export const sampleModels = { "claude-plan": "claude-sonnet-5-5", chatgpt: "gpt-6-luna" } as const;
export type SampleProfile = keyof typeof sampleModels;
/** Models a run may pin explicitly, per subscription profile. Anything else is refused. */
export const liveModels: Readonly<Record<SampleProfile, readonly string[]>> = {
  "claude-plan": ["claude-opus-5", "claude-opus-5-5", "claude-sonnet-5-5"],
  chatgpt: ["gpt-6-luna"],
};
export function isLiveModel(profile: unknown, model: unknown): boolean {
  return (
    typeof profile === "string" &&
    Object.hasOwn(liveModels, profile) &&
    typeof model === "string" &&
    liveModels[profile as SampleProfile].includes(model)
  );
}

export interface TirionRequest {
  /** Absolute path of an isolated, trusted workspace (a clean copy of the bad tree). */
  readonly cwd: string;
  /** Instruction text. Must not start with `@` (Tirion would read that as a file path). */
  readonly prompt: string;
  /** Integer wall-clock bound passed to `--timeout`, 1..900. */
  readonly timeoutSeconds: number;
  readonly signal?: AbortSignal;
  /** Pin the subscription profile for the opt-in sample; never silently use the default model. */
  readonly profile?: SampleProfile;
  /** Explicit model from `liveModels[profile]`; requires `profile`. Defaults to `sampleModels`. */
  readonly model?: string;
}

export interface TirionOptions {
  /** Executable to run; default `tirion`. Never interpreted by a shell. */
  readonly command?: string;
  /** Cap on captured stdout bytes; default 1 MiB. Exceeding it kills the run. */
  readonly maxOutputBytes?: number;
  /** Extra time past `--timeout` before the process is force-killed; default 10 s. */
  readonly killGraceMs?: number;
  /** Environment to filter from; default `process.env`. Only allowlisted keys are forwarded. */
  readonly env?: NodeJS.ProcessEnv;
  /** Additional exact variable names to forward (e.g. a provider key this runner needs). */
  readonly extraEnvKeys?: readonly string[];
  /** Test seam. */
  readonly spawnFn?: SpawnLike;
}

export interface TirionSuccess {
  readonly ok: true;
  /** The assistant's answer: a proposed patch as text. Untrusted until verified. */
  readonly text: string;
  /** Usage/cost block from the result JSON when present (shape owned by Tirion). */
  readonly usage?: unknown;
  readonly durationMs: number;
}

export type TirionFailureKind =
  /** Exit 75: provider disconnect etc. Caller decides about the single plan-allowed retry. */
  | "transient"
  /** Tirion's own `--timeout` fired (exit 143) or the host watchdog had to kill it. */
  | "timeout"
  | "aborted"
  | "invalid_request"
  | "spawn_error"
  /** Any other non-zero exit, including fail-on-ask denials. Not retryable. */
  | "nonzero_exit"
  | "output_too_large"
  /** Exit 0 but stdout was not a usable result-json object, or it reported an error. */
  | "invalid_output"
  /** Provider rejected the request because subscription usage or rate limits were exhausted. */
  | "usage_limit";

export interface TirionFailure {
  readonly ok: false;
  readonly kind: TirionFailureKind;
  /** True only for `transient`; the adapter itself never retries. */
  readonly retryable: boolean;
  readonly message: string;
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly durationMs: number;
}

export type TirionResult = TirionSuccess | TirionFailure;

/** Minimal child-process surface used here, so tests can inject a fake. */
export interface ChildLike {
  readonly pid?: number | undefined;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  on(event: "error", listener: (err: Error) => void): unknown;
  on(
    event: "close",
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}
export type SpawnLike = (
  command: string,
  args: readonly string[],
  options: {
    cwd: string;
    env: NodeJS.ProcessEnv;
    shell: false;
    detached: boolean;
    stdio: ["ignore", "pipe", "pipe"];
    windowsHide: true;
  },
) => ChildLike;

const ENV_ALLOWLIST: readonly string[] = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TMPDIR",
  "TERM",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_STATE_HOME",
  "TIRION_HOME",
  "TIRION_SETTINGS_PATH",
];

/** Build the child's environment: only forward provider keys explicitly requested by the caller. */
export function buildTirionEnv(
  source: NodeJS.ProcessEnv,
  extraKeys: readonly string[] = [],
): NodeJS.ProcessEnv {
  const allowed = new Set([...ENV_ALLOWLIST, ...extraKeys]);
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined && allowed.has(key)) out[key] = value;
  }
  return out;
}

/** Exact argv (without the executable). Exported so tests pin the safety flags. */
export function buildTirionArgs(
  cwd: string,
  prompt: string,
  timeoutSeconds: number,
  profile?: TirionRequest["profile"],
  model?: string,
): string[] {
  if (model !== undefined && !isLiveModel(profile, model)) throw new Error("unsupported model");
  return [
    ...(profile
      ? ["--build-provider-profile", profile, "--build-base-model", model ?? sampleModels[profile]]
      : []),
    "--deny-tool",
    "*",
    "--max-model-requests",
    "1",
    // Room for complete replacements of both approved files (about 48 KB of text, plus reasoning).
    "--max-output-tokens",
    "32768",
    "--cd",
    cwd,
    "--mode",
    "ask",
    "--prompt-permission-mode",
    "fail-on-ask",
    "--format",
    "result-json",
    "--timeout",
    String(timeoutSeconds),
    "--quiet",
    "--ephemeral",
    "--no-subagents",
    "--no-memory-auto-save",
    // `=` form so a prompt starting with `-` can never be parsed as a flag.
    `--prompt=${prompt}`,
  ];
}

function validateRequest(req: TirionRequest): string | null {
  if (typeof req.cwd !== "string" || !isAbsolute(req.cwd) || req.cwd.includes("\0")) {
    return "cwd must be an absolute path";
  }
  if (typeof req.prompt !== "string" || req.prompt.trim() === "" || req.prompt.includes("\0")) {
    return "prompt must be non-empty text without NUL bytes";
  }
  if (/^\s*[@/]/.test(req.prompt)) return "file references and slash commands are not permitted";
  if (
    req.profile !== undefined &&
    (typeof req.profile !== "string" || !Object.hasOwn(sampleModels, req.profile))
  )
    return "unsupported profile";
  if (req.model !== undefined && !isLiveModel(req.profile, req.model)) return "unsupported model";
  if (Buffer.byteLength(req.prompt) > MAX_PROMPT_BYTES) return "prompt is too large";
  if (
    !Number.isInteger(req.timeoutSeconds) ||
    req.timeoutSeconds < 1 ||
    req.timeoutSeconds > MAX_TIMEOUT_SECONDS
  ) {
    return `timeoutSeconds must be an integer from 1 to ${MAX_TIMEOUT_SECONDS}`;
  }
  return null;
}

/** Parse the aggregate `result-json` object; returns text or a reason it is unusable. */
export function parseResultJson(
  stdout: string,
): { text: string; usage?: unknown } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return { error: "stdout is not a single JSON object" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { error: "result JSON is not an object" };
  }
  const obj = parsed as Record<string, unknown>;
  const error = obj.error;
  const errorCode =
    typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code.toLowerCase()
      : typeof error === "string"
        ? error.toLowerCase()
        : "";
  const errorMessage =
    typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
      ? error.message.toLowerCase()
      : "";
  const usageLimit = /(?:rate.?limit|usage.?limit|quota.?exceed|insufficient_quota)/.test(
    `${errorCode} ${errorMessage}`,
  );
  if (usageLimit) return { error: "provider usage limit reached" };
  if (obj.is_error === true || obj.isError === true) return { error: "result reports an error" };
  if (error !== undefined && error !== null && error !== false) {
    return { error: "result reports an error" };
  }
  // https://www.tirioncode.com/docs/automation/ — never interpret diagnostics as a patch.
  const outcome = obj.outcome;
  const completed =
    typeof outcome === "object" && outcome !== null && "status" in outcome
      ? outcome.status === "completed"
      : outcome === "completed" || outcome === "success";
  if (
    !completed ||
    (obj.exit_classification !== undefined && obj.exit_classification !== "success") ||
    (obj.exit_code !== undefined && obj.exit_code !== 0)
  ) {
    return { error: "unsuccessful or unknown outcome" };
  }
  if (typeof obj.final_text !== "string" || !obj.final_text.trim()) {
    return { error: "result JSON has no final_text" };
  }
  return { text: obj.final_text, usage: obj.usage };
}

function killTree(child: ChildLike, detached: boolean): void {
  try {
    if (detached && typeof child.pid === "number" && child.pid > 0) {
      process.kill(-child.pid, "SIGKILL");
      return;
    }
  } catch {
    // fall through to the direct kill
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // already gone
  }
}

export async function runTirion(
  req: TirionRequest,
  options: TirionOptions = {},
): Promise<TirionResult> {
  const started = Date.now();
  const fail = (
    kind: TirionFailureKind,
    message: string,
    exitCode: number | null = null,
    signal: string | null = null,
  ): TirionFailure => ({
    ok: false,
    kind,
    retryable: kind === "transient",
    message,
    exitCode,
    signal,
    durationMs: Date.now() - started,
  });

  const invalid = validateRequest(req);
  if (invalid) return fail("invalid_request", invalid);
  if (req.signal?.aborted) return fail("aborted", "aborted before start");

  let cwd: string;
  try {
    cwd = await realpath(req.cwd);
    if (!(await stat(cwd)).isDirectory()) return fail("invalid_request", "cwd is not a directory");
  } catch {
    return fail("invalid_request", "cwd does not exist");
  }
  if (req.signal?.aborted) return fail("aborted", "aborted before start");

  const maxOut = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const grace = options.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
  const spawnFn: SpawnLike = options.spawnFn ?? (spawn as unknown as SpawnLike);
  const detached = process.platform !== "win32";

  return new Promise<TirionResult>((resolve) => {
    let child: ChildLike;
    try {
      child = spawnFn(
        options.command ?? "tirion",
        buildTirionArgs(cwd, req.prompt, req.timeoutSeconds, req.profile, req.model),
        {
          cwd,
          env: buildTirionEnv(options.env ?? process.env, options.extraEnvKeys),
          shell: false,
          detached,
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        },
      );
    } catch {
      resolve(fail("spawn_error", "could not start tirion"));
      return;
    }

    const chunks: Buffer[] = [];
    let outBytes = 0;
    let forced: "timeout" | "aborted" | "output_too_large" | null = null;
    let settled = false;

    const finish = (result: TirionResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      req.signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const force = (why: "timeout" | "aborted" | "output_too_large"): void => {
      if (forced === null) forced = why;
      killTree(child, detached);
    };
    const onAbort = (): void => force("aborted");
    const watchdog = setTimeout(() => force("timeout"), req.timeoutSeconds * 1000 + grace);

    req.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.on("data", (chunk: Buffer | string) => {
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      outBytes += buf.length;
      if (outBytes > maxOut) {
        chunks.length = 0;
        force("output_too_large");
      } else if (forced === null) {
        chunks.push(buf);
      }
    });
    // Drain and discard stderr: it can echo prompts, paths or credentials and is never surfaced.
    child.stderr?.on("data", () => {});

    child.on("error", () => {
      finish(fail("spawn_error", "tirion process error"));
    });

    child.on("close", (code, signal) => {
      if (forced === "aborted") return finish(fail("aborted", "aborted by caller", code, signal));
      if (forced === "output_too_large") {
        return finish(fail("output_too_large", `stdout exceeded ${maxOut} bytes`, code, signal));
      }
      if (forced === "timeout" || code === TIRION_TIMEOUT_EXIT_CODE) {
        return finish(fail("timeout", "tirion run timed out", code, signal));
      }
      if (code === TIRION_TRANSIENT_EXIT_CODE) {
        return finish(fail("transient", "tirion exited 75 (transient); not retried", code, signal));
      }
      if (code !== 0) {
        return finish(
          fail("nonzero_exit", `tirion exited with ${code ?? signal ?? "unknown"}`, code, signal),
        );
      }
      const parsed = parseResultJson(Buffer.concat(chunks).toString("utf8"));
      if ("error" in parsed)
        return finish(
          fail(
            parsed.error === "provider usage limit reached" ? "usage_limit" : "invalid_output",
            parsed.error,
            code,
            signal,
          ),
        );
      finish({
        ok: true,
        text: parsed.text,
        ...(parsed.usage === undefined ? {} : { usage: parsed.usage }),
        durationMs: Date.now() - started,
      });
    });
  });
}
