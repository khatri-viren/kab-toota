import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildTirionArgs,
  buildTirionEnv,
  type ChildLike,
  parseResultJson,
  runTirion,
  type SpawnLike,
  type TirionFailure,
} from "../src/integrations/tirion/index.js";

class FakeChild extends EventEmitter implements ChildLike {
  pid = undefined;
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed: string[] = [];
  kill(signal: NodeJS.Signals = "SIGTERM"): boolean {
    this.killed.push(signal);
    queueMicrotask(() => this.emit("close", null, signal));
    return true;
  }
  /** Emit output then close, like a real process. */
  finish(code: number | null, stdout = "", stderr = ""): void {
    if (stdout) this.stdout.write(stdout);
    if (stderr) this.stderr.write(stderr);
    setImmediate(() => this.emit("close", code, null));
  }
}

interface Call {
  command: string;
  args: readonly string[];
  options: Parameters<SpawnLike>[2];
}

function harness(script: (child: FakeChild) => void) {
  const calls: Call[] = [];
  const children: FakeChild[] = [];
  const spawnFn: SpawnLike = (command, args, options) => {
    const child = new FakeChild();
    calls.push({ command, args, options });
    children.push(child);
    queueMicrotask(() => script(child));
    return child;
  };
  return { spawnFn, calls, children };
}

const ok = (text: string) =>
  JSON.stringify({ outcome: "completed", final_text: text, usage: { tokens: 3 } });

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tirion-test-"));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

const req = (extra: Partial<Parameters<typeof runTirion>[0]> = {}) => ({
  cwd: dir,
  prompt: "propose a patch as a unified diff",
  timeoutSeconds: 60,
  ...extra,
});

describe("runTirion", () => {
  it("returns the answer text and uses read-only, fail-closed flags without a shell", async () => {
    const h = harness((c) => c.finish(0, ok("diff --git a/x b/x")));
    const res = await runTirion(req(), { spawnFn: h.spawnFn, command: "tirion" });
    expect(res).toMatchObject({ ok: true, text: "diff --git a/x b/x", usage: { tokens: 3 } });

    const [call] = h.calls;
    expect(call?.command).toBe("tirion");
    expect(call?.options.shell).toBe(false);
    expect(call?.options.stdio).toEqual(["ignore", "pipe", "pipe"]);
    const args = call?.args ?? [];
    const at = (flag: string) => args[args.indexOf(flag) + 1];
    expect(at("--mode")).toBe("ask");
    expect(at("--format")).toBe("result-json");
    expect(at("--prompt-permission-mode")).toBe("fail-on-ask");
    expect(at("--timeout")).toBe("60");
    expect(args).toContain("--prompt=propose a patch as a unified diff");
    for (const forbidden of ["--allow-network", "--access", "build", "auto-approve-ask"]) {
      expect(args).not.toContain(forbidden);
    }
  });

  it("accepts the current nested outcome and pins a one-request, tool-free sample", async () => {
    const result = {
      outcome: { status: "completed" },
      exit_classification: "success",
      exit_code: 0,
      final_text: "ok",
    };
    const h = harness((c) => c.finish(0, JSON.stringify(result)));
    expect(await runTirion(req({ profile: "claude-plan" }), { spawnFn: h.spawnFn })).toMatchObject({
      ok: true,
      text: "ok",
    });
    const args = h.calls[0].args;
    for (const [flag, value] of Object.entries({
      "--build-provider-profile": "claude-plan",
      "--build-base-model": "claude-sonnet-5-5",
      "--deny-tool": "*",
      "--max-model-requests": "1",
      "--max-output-tokens": "32768",
    }))
      expect(args[args.indexOf(flag) + 1]).toBe(value);
    for (const invalid of [
      { exit_code: 1 },
      { exit_classification: "cancelled" },
      { outcome: { status: "incomplete" } },
      { outcome: { status: "failed" } },
      { outcome: null },
    ]) {
      expect(parseResultJson(JSON.stringify({ ...result, ...invalid }))).toHaveProperty("error");
    }
  });

  it("pins ChatGPT to Luna with no model fallback and refuses unknown routes before spawn", async () => {
    const h = harness((child) => child.finish(75));
    for (const profile of ["openai", "constructor", "", "__proto__"]) {
      expect(
        await runTirion(req({ profile: profile as never }), { spawnFn: h.spawnFn }),
      ).toMatchObject({ kind: "invalid_request" });
    }
    await runTirion(req({ profile: "chatgpt" }), { spawnFn: h.spawnFn });
    expect(h.calls).toHaveLength(1);
    const args = h.calls[0].args;
    expect(args[args.indexOf("--build-provider-profile") + 1]).toBe("chatgpt");
    expect(args[args.indexOf("--build-base-model") + 1]).toBe("gpt-6-luna");
    expect(args[args.indexOf("--max-model-requests") + 1]).toBe("1");
    expect(args[args.indexOf("--deny-tool") + 1]).toBe("*");
  });

  it("pins an explicitly chosen model only from the profile's allowlist", async () => {
    const h = harness((child) => child.finish(0, ok("p")));
    for (const [profile, model] of [
      ["claude-plan", "claude-opus-5"],
      ["claude-plan", "claude-opus-5-5"],
      ["claude-plan", "claude-sonnet-5-5"],
      ["chatgpt", "gpt-6-luna"],
    ] as const) {
      const args = buildTirionArgs("/w", "p", 5, profile, model);
      expect(args.slice(0, 4)).toEqual([
        "--build-provider-profile",
        profile,
        "--build-base-model",
        model,
      ]);
      expect(args.filter((a) => a === "--build-base-model")).toHaveLength(1);
    }
    for (const [profile, model] of [
      ["chatgpt", "claude-opus-5"],
      ["claude-plan", "gpt-6-luna"],
      ["claude-plan", "claude-opus-4"],
      ["claude-plan", ""],
      [undefined, "claude-opus-5"],
    ] as const) {
      expect(() => buildTirionArgs("/w", "p", 5, profile, model)).toThrow(/model/);
      expect(
        await runTirion(req({ profile, model } as never), { spawnFn: h.spawnFn }),
      ).toMatchObject({ kind: "invalid_request", message: "unsupported model" });
    }
    expect(h.calls).toHaveLength(0);
    await runTirion(req({ profile: "claude-plan", model: "claude-opus-5" }), {
      spawnFn: h.spawnFn,
    });
    const args = h.calls[0].args;
    expect(args[args.indexOf("--build-base-model") + 1]).toBe("claude-opus-5");
  });

  it("keeps a hyphen-leading prompt as a prompt value", () => {
    const args = buildTirionArgs("/w", "--mode build", 5);
    expect(args.at(-1)).toBe("--prompt=--mode build");
    expect(args.filter((a) => a === "--mode")).toHaveLength(1);
  });

  it("only forwards allowlisted settings and explicitly selected credentials", async () => {
    const h = harness((c) => c.finish(0, ok("p")));
    await runTirion(req(), {
      spawnFn: h.spawnFn,
      env: {
        PATH: "/bin",
        HOME: "/h",
        TIRION_PROFILE: "x",
        OPENAI_API_KEY: "sk-model",
        AWS_SECRET_ACCESS_KEY: "leak",
        GITHUB_TOKEN: "leak",
        FI_API_KEY: "leak",
        SONAR_TOKEN: "leak",
      },
    });
    expect(h.calls[0]?.options.env).toEqual({
      PATH: "/bin",
      HOME: "/h",
    });
    expect(buildTirionEnv({ CUSTOM: "1", NOPE: "2" }, ["CUSTOM"])).toEqual({ CUSTOM: "1" });
  });

  it("reports exit 75 as transient and retryable, with exactly one spawn", async () => {
    const h = harness((c) => c.finish(75, "", "provider disconnected sk-secret"));
    const res = (await runTirion(req(), { spawnFn: h.spawnFn })) as TirionFailure;
    expect(res).toMatchObject({ ok: false, kind: "transient", retryable: true, exitCode: 75 });
    expect(h.calls).toHaveLength(1);
    expect(JSON.stringify(res)).not.toContain("sk-secret");
  });

  it("treats other non-zero exits (e.g. permission denial) as non-retryable", async () => {
    const h = harness((c) => c.finish(1, "", "permission denied: edit"));
    const res = (await runTirion(req(), { spawnFn: h.spawnFn })) as TirionFailure;
    expect(res).toMatchObject({ ok: false, kind: "nonzero_exit", retryable: false, exitCode: 1 });
    expect(res.message).not.toContain("permission denied: edit");
  });

  it("maps Tirion's own timeout exit 143 to timeout", async () => {
    const h = harness((c) => c.finish(143, "{}"));
    const res = await runTirion(req(), { spawnFn: h.spawnFn });
    expect(res).toMatchObject({ ok: false, kind: "timeout", retryable: false });
  });

  it("force-kills a hung process after timeout plus grace", async () => {
    vi.useFakeTimers();
    // Filesystem validation uses real I/O. Start the fake clock only once spawn ran.
    let notify!: () => void;
    const spawned = new Promise<void>((resolve) => {
      notify = resolve;
    });
    const h = harness(() => notify());
    const p = runTirion(req({ timeoutSeconds: 2 }), { spawnFn: h.spawnFn, killGraceMs: 500 });
    await spawned;
    await vi.advanceTimersByTimeAsync(2499);
    expect(h.children[0]?.killed).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toMatchObject({ ok: false, kind: "timeout" });
    expect(h.children[0]?.killed).toEqual(["SIGKILL"]);
  });

  it("aborts via signal, and never spawns when already aborted", async () => {
    const pre = harness(() => {});
    const ac0 = new AbortController();
    ac0.abort();
    expect(await runTirion(req({ signal: ac0.signal }), { spawnFn: pre.spawnFn })).toMatchObject({
      ok: false,
      kind: "aborted",
    });
    expect(pre.calls).toHaveLength(0);

    const h = harness(() => {});
    const ac = new AbortController();
    const p = runTirion(req({ signal: ac.signal }), { spawnFn: h.spawnFn });
    await vi.waitFor(() => expect(h.children).toHaveLength(1));
    ac.abort();
    expect(await p).toMatchObject({ ok: false, kind: "aborted" });
    expect(h.children[0]?.killed).toEqual(["SIGKILL"]);
  });

  it("kills the run and discards output beyond the byte cap", async () => {
    const h = harness((c) => c.stdout.write("x".repeat(100)));
    const res = await runTirion(req(), { spawnFn: h.spawnFn, maxOutputBytes: 50 });
    expect(res).toMatchObject({ ok: false, kind: "output_too_large" });
    expect(h.children[0]?.killed).toEqual(["SIGKILL"]);
  });

  it("classifies provider usage-limit errors from result-json without exposing provider text", async () => {
    const h = harness((c) =>
      c.finish(0, JSON.stringify({ outcome: "failed", error: { code: "rate_limit_error", message: "subscription quota details" } })),
    );
    const result = await runTirion(req(), { spawnFn: h.spawnFn });
    expect(result).toMatchObject({ ok: false, kind: "usage_limit", message: "provider usage limit reached" });
    expect(JSON.stringify(result)).not.toContain("subscription quota details");
  });

  it("fails closed on malformed, empty or error-flagged result JSON despite exit 0", async () => {
    for (const body of [
      "not json",
      "[]",
      "{}",
      ok("  "),
      JSON.stringify({ outcome: "completed", final_text: "diff", is_error: true }),
      JSON.stringify({ outcome: "permission_fail", final_text: "diff" }),
      JSON.stringify({ outcome: "completed", final_text: "diff", error: { code: "x" } }),
    ]) {
      const h = harness((c) => c.finish(0, body));
      const res = await runTirion(req(), { spawnFn: h.spawnFn });
      expect(res, body).toMatchObject({ ok: false, kind: "invalid_output" });
    }
  });

  it("rejects invalid requests before spawning", async () => {
    const h = harness(() => {});
    const bad = [
      req({ cwd: "relative/dir" }),
      req({ cwd: join(dir, "missing") }),
      req({ prompt: "" }),
      req({ prompt: "@/etc/passwd" }),
      req({ prompt: "  /help" }),
      req({ prompt: "\n@input" }),
      req({ prompt: "a\0b" }),
      req({ prompt: "x".repeat(200 * 1024) }),
      req({ timeoutSeconds: 0 }),
      req({ timeoutSeconds: 1.5 }),
      req({ timeoutSeconds: 901 }),
    ];
    for (const r of bad) {
      expect(await runTirion(r, { spawnFn: h.spawnFn })).toMatchObject({
        ok: false,
        kind: "invalid_request",
      });
    }
    expect(h.calls).toHaveLength(0);
  });

  it("reports spawn failures without exposing details", async () => {
    const h = harness((c) => c.emit("error", new Error("ENOENT /secret/path")));
    const res = (await runTirion(req(), { spawnFn: h.spawnFn })) as TirionFailure;
    expect(res).toMatchObject({ ok: false, kind: "spawn_error" });
    expect(res.message).not.toContain("/secret/path");

    const thrower: SpawnLike = () => {
      throw new Error("boom");
    };
    expect(await runTirion(req(), { spawnFn: thrower })).toMatchObject({ kind: "spawn_error" });
  });
});

describe("parseResultJson", () => {
  it("never treats diagnostic text as a successful answer", () => {
    expect(
      parseResultJson(JSON.stringify({ outcome: "completed", message: "failed" })),
    ).toHaveProperty("error");
  });
});
