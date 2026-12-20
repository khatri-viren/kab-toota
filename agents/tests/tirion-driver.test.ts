import { EventEmitter } from "node:events";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createTirionRepairDriver,
  type TirionClient,
  TirionDriverError,
  type TirionDriverOptions,
} from "../src/integrations/tirion/driver.js";
import type {
  ChildLike,
  SpawnLike,
  TirionRequest,
  TirionResult,
} from "../src/integrations/tirion/index.js";
import { fixtureDriver } from "../src/runtime/fixtures.js";

const limits = {
  runMicros: 1_000,
  caseMicros: 500,
  providerMicros: { tirion: 400, omega: 0 },
  backupMicros: 100,
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tirion-driver-test-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const okResult = (...given: [usage?: unknown]): TirionResult => ({
  ok: true,
  text: "diff",
  durationMs: 1,
  // No argument means the default usage block; an explicit undefined means no usage at all.
  ...(given.length > 0 && given[0] === undefined ? {} : { usage: given[0] ?? { tokens: 3 } }),
});

function fakeClient(result: TirionResult | (() => TirionResult | Promise<TirionResult>)) {
  const calls: { req: TirionRequest; options: unknown }[] = [];
  const client: TirionClient = async (req, options) => {
    calls.push({ req, options });
    return typeof result === "function" ? result() : result;
  };
  return { client, calls };
}

const make = (over: Partial<TirionDriverOptions> = {}) =>
  createTirionRepairDriver({
    profile: "claude-plan",
    limits,
    maxMicros: 200,
    workspace: dir,
    trustedIsolation: true,
    accounting: () => 7,
    ...over,
  });

const signal = () => new AbortController().signal;

describe("createTirionRepairDriver options", () => {
  it("builds a non-sample driver with the exact limits and per-call reservation", () => {
    const driver = make();
    expect(driver.id).toBe("tirion-claude-plan-claude-sonnet-5-5-v1");
    expect(driver.id).not.toBe(fixtureDriver.id);
    expect(driver.id.startsWith("sample-")).toBe(false);
    expect(driver.maxMicros).toBe(200);
    expect(driver.limits).toEqual(limits);
    expect(make({ profile: "chatgpt" }).id).toBe("tirion-chatgpt-gpt-6-luna-v1");
    expect(make({ id: "reviewed-driver.v2" }).id).toBe("reviewed-driver.v2");
  });

  it("copies the limits so later caller mutation cannot widen them", () => {
    const mutable = { ...limits, providerMicros: { ...limits.providerMicros } };
    const driver = make({ limits: mutable });
    mutable.providerMicros.tirion = 1_000_000;
    mutable.runMicros = 1_000_000;
    expect(driver.limits).toEqual(limits);
  });

  it("requires an explicit supported profile", () => {
    const bad: unknown[] = [undefined, "", "openai", "constructor", "__proto__", 1, null];
    for (const profile of bad) {
      expect(() => make({ profile: profile as never })).toThrow(TirionDriverError);
    }
  });

  it("requires isolation attestation, an absolute workspace and accounting", () => {
    for (const over of [
      { trustedIsolation: false },
      { trustedIsolation: undefined },
      { trustedIsolation: "yes" },
      { workspace: "relative/dir" },
      { workspace: "" },
      { workspace: `${dir}\0x` },
      { workspace: undefined },
      { accounting: undefined },
      { accounting: "free" },
      { client: "nope" },
    ]) {
      expect(() => make(over as never), JSON.stringify(over)).toThrow(TirionDriverError);
    }
    expect(() => createTirionRepairDriver(undefined as never)).toThrow(TirionDriverError);
  });

  it("rejects missing, invalid or unreservable limits and reservations", () => {
    const cases: Partial<TirionDriverOptions>[] = [
      { limits: undefined as never },
      { maxMicros: undefined as never },
      { maxMicros: 0 },
      { maxMicros: -1 },
      { maxMicros: 1.5 },
      { maxMicros: Number.MAX_SAFE_INTEGER + 1 },
      // Each ceiling is individually too small for the reservation.
      { maxMicros: 401 },
      { limits: { ...limits, caseMicros: 199 } },
      { limits: { ...limits, runMicros: 250, backupMicros: 100 } },
      { limits: { ...limits, providerMicros: { tirion: 0, omega: 0 } } },
      { limits: { ...limits, backupMicros: 2_000 } },
      { limits: { ...limits, extra: 1 } as never },
    ];
    for (const over of cases) {
      expect(() => make(over), JSON.stringify(over)).toThrow(TirionDriverError);
    }
  });

  it("rejects fixture and sample driver ids and malformed ids", () => {
    for (const id of [
      fixtureDriver.id,
      "sample-claude-plan-v1",
      "SAMPLE-x",
      "",
      "a b",
      "-x",
      "a/b",
    ]) {
      expect(() => make({ id }), id).toThrow(TirionDriverError);
    }
  });

  it("bounds the per-call timeout to the client's 15 minute maximum", () => {
    for (const timeoutSeconds of [0, 1.5, 901, Number.NaN]) {
      expect(() => make({ timeoutSeconds })).toThrow(TirionDriverError);
    }
    expect(() => make({ timeoutSeconds: 900 })).not.toThrow();
  });

  it("accepts only an allowlisted model for the profile and names it in the id", () => {
    expect(make({ model: "claude-opus-5" }).id).toBe("tirion-claude-plan-claude-opus-5-v1");
    expect(make({ profile: "chatgpt", model: "gpt-6-luna" }).id).toBe(
      "tirion-chatgpt-gpt-6-luna-v1",
    );
    for (const model of ["", "gpt-6-luna", "claude-opus-4", "claude-opus-5 ", 5]) {
      expect(() => make({ model: model as never }), String(model)).toThrow(TirionDriverError);
    }
    expect(() => make({ profile: "chatgpt", model: "claude-opus-5" })).toThrow(TirionDriverError);
  });
});

describe("invoke", () => {
  it("runs the client once with the pinned profile, the empty workspace and the caller's signal", async () => {
    const h = fakeClient(okResult());
    const accounted: unknown[] = [];
    const driver = make({
      client: h.client,
      timeoutSeconds: 30,
      accounting: (usage, context) => {
        accounted.push([usage, context]);
        return 42;
      },
    });
    const s = signal();
    const out = await driver.invoke("fix it", s);
    expect(out).toEqual({ result: okResult(), actualMicros: 42 });
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]?.req).toEqual({
      cwd: realpathSync(dir),
      prompt: "fix it",
      signal: s,
      timeoutSeconds: 30,
      profile: "claude-plan",
    });
    expect(accounted).toEqual([
      [{ tokens: 3 }, { profile: "claude-plan", model: "claude-sonnet-5-5" }],
    ]);
  });

  it("passes an explicit model and timeout to the client, and the model to accounting", async () => {
    const h = fakeClient(okResult());
    const accounted: unknown[] = [];
    const driver = make({
      client: h.client,
      model: "claude-opus-5",
      timeoutSeconds: 900,
      accounting: (_usage, context) => {
        accounted.push(context);
        return null;
      },
    });
    const s = signal();
    expect(await driver.invoke("fix it", s)).toEqual({ result: okResult(), actualMicros: null });
    expect(h.calls.map((call) => call.req)).toEqual([
      {
        cwd: realpathSync(dir),
        prompt: "fix it",
        signal: s,
        timeoutSeconds: 900,
        profile: "claude-plan",
        model: "claude-opus-5",
      },
    ]);
    expect(accounted).toEqual([{ profile: "claude-plan", model: "claude-opus-5" }]);
  });

  it("settles only an exact, verified integer cost; zero only when accounting says zero", async () => {
    const run = async (accounting: TirionDriverOptions["accounting"], result = okResult()) =>
      (await make({ client: fakeClient(result).client, accounting }).invoke("p", signal()))
        .actualMicros;
    expect(await run(() => 0)).toBe(0);
    expect(await run(async () => 5)).toBe(5);
    for (const bad of [
      null,
      undefined,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      2 ** 60,
      "3",
    ]) {
      expect(await run(() => bad as never), String(bad)).toBeNull();
    }
    expect(
      await run(() => {
        throw new Error("sk-secret");
      }),
    ).toBeNull();
    expect(await run(() => Promise.reject(new Error("x")))).toBeNull();
  });

  it("keeps unknown usage null and never calls accounting without a usage block", async () => {
    let calls = 0;
    const accounting = () => {
      calls++;
      return 0;
    };
    const none = fakeClient(okResult(undefined));
    expect(await make({ client: none.client, accounting }).invoke("p", signal())).toMatchObject({
      actualMicros: null,
    });
    const failed: TirionResult = {
      ok: false,
      kind: "transient",
      retryable: true,
      message: "m",
      exitCode: 75,
      signal: null,
      durationMs: 1,
    };
    const f = fakeClient(failed);
    const out = await make({ client: f.client, accounting }).invoke("p", signal());
    expect(out).toEqual({ result: failed, actualMicros: null });
    expect(calls).toBe(0);
  });

  it("never retries a transient failure: exactly one client call", async () => {
    const f = fakeClient({
      ok: false,
      kind: "transient",
      retryable: true,
      message: "m",
      exitCode: 75,
      signal: null,
      durationMs: 1,
    });
    const out = await make({ client: f.client }).invoke("p", signal());
    expect(out.result).toMatchObject({ ok: false, kind: "transient" });
    expect(f.calls).toHaveLength(1);
  });

  it("turns a throwing client into a failure with unknown cost", async () => {
    const out = await make({
      client: async () => {
        throw new Error("/secret/path");
      },
    }).invoke("p", signal());
    expect(out.actualMicros).toBeNull();
    expect(out.result).toMatchObject({ ok: false, kind: "spawn_error" });
    expect(JSON.stringify(out)).not.toContain("/secret");
  });

  it("refuses a non-empty, missing or non-directory workspace without calling the client", async () => {
    const h = fakeClient(okResult());
    writeFileSync(join(dir, "x.txt"), "target data");
    const file = join(dir, "x.txt");
    for (const workspace of [dir, join(dir, "missing"), file]) {
      const out = await make({ client: h.client, workspace }).invoke("p", signal());
      expect(out.actualMicros).toBeNull();
      expect(out.result).toMatchObject({ ok: false, kind: "invalid_request" });
    }
    expect(h.calls).toHaveLength(0);
  });

  it("distrusts an answer when the run left files in the workspace", async () => {
    const h = fakeClient(() => {
      writeFileSync(join(dir, "edited.ts"), "x");
      return okResult();
    });
    const out = await make({ client: h.client, accounting: () => 9 }).invoke("p", signal());
    expect(out.result).toMatchObject({ ok: false, kind: "invalid_output" });
    // The call was paid for, so the verified cost is still reported.
    expect(out.actualMicros).toBe(9);
    // The next call refuses because the workspace is no longer empty.
    const again = await make({ client: h.client }).invoke("p", signal());
    expect(again.result).toMatchObject({ ok: false, kind: "invalid_request" });
    expect(h.calls).toHaveLength(1);
  });

  it("records the opted-in estimate for any call that reached the client, and only then", async () => {
    const unproven = make({ client: fakeClient(okResult(undefined)).client, estimateMicros: 50 });
    expect(await unproven.invoke("p", signal())).toMatchObject({
      actualMicros: 50,
      estimated: true,
    });
    const proven = make({ client: fakeClient(okResult()).client, estimateMicros: 50 });
    expect(await proven.invoke("p", signal())).toEqual({ result: okResult(), actualMicros: 7 });
    const thrown = make({
      client: async () => {
        throw new Error("x");
      },
      accounting: () => null,
      estimateMicros: 50,
    });
    expect(await thrown.invoke("p", signal())).toMatchObject({
      result: { ok: false, kind: "spawn_error" },
      actualMicros: 50,
      estimated: true,
    });
    // The client never ran: nothing was used, nothing is estimated.
    writeFileSync(join(dir, "x.txt"), "target data");
    const blocked = make({ client: fakeClient(okResult()).client, estimateMicros: 50 });
    expect(await blocked.invoke("p", signal())).toMatchObject({ actualMicros: null });
    for (const estimateMicros of [0, -1, 1.5, 201, Number.NaN]) {
      expect(() => make({ estimateMicros }), String(estimateMicros)).toThrow(TirionDriverError);
    }
  });

  it("refuses overlapping calls", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const h = fakeClient(async () => {
      await gate;
      return okResult();
    });
    const driver = make({ client: h.client });
    const first = driver.invoke("p", signal());
    await new Promise((resolve) => setImmediate(resolve));
    const second = await driver.invoke("p", signal());
    expect(second).toMatchObject({
      result: { ok: false, kind: "invalid_request" },
      actualMicros: null,
    });
    release();
    expect((await first).actualMicros).toBe(7);
    expect(h.calls).toHaveLength(1);
    // Usable again once the first call finished.
    expect((await driver.invoke("p", signal())).actualMicros).toBe(7);
  });
});

class FakeChild extends EventEmitter implements ChildLike {
  pid = undefined;
  stdout = new PassThrough();
  stderr = new PassThrough();
  kill(): boolean {
    return true;
  }
}

describe("with the real client and a fake process", () => {
  it("spawns once, pinned to one tool-free request, with no credentials forwarded", async () => {
    const calls: { args: readonly string[]; env: NodeJS.ProcessEnv; cwd: string }[] = [];
    const spawnFn: SpawnLike = (_command, args, options) => {
      calls.push({ args, env: options.env, cwd: options.cwd });
      const child = new FakeChild();
      queueMicrotask(() => {
        child.stdout.write(
          JSON.stringify({ outcome: "completed", final_text: "patch", usage: { micros: 11 } }),
        );
        setImmediate(() => child.emit("close", 0, null));
      });
      return child;
    };
    const driver = make({
      profile: "chatgpt",
      accounting: (usage) => (usage as { micros: number }).micros,
      clientOptions: {
        spawnFn,
        env: { PATH: "/bin", OPENAI_API_KEY: "sk-leak", GITHUB_TOKEN: "leak" },
      },
    });
    const out = await driver.invoke("propose a patch", signal());
    expect(out).toMatchObject({ result: { ok: true, text: "patch" }, actualMicros: 11 });
    expect(calls).toHaveLength(1);
    const args = calls[0]?.args ?? [];
    const at = (flag: string) => args[args.indexOf(flag) + 1];
    expect(at("--build-provider-profile")).toBe("chatgpt");
    expect(at("--build-base-model")).toBe("gpt-6-luna");
    expect(at("--max-model-requests")).toBe("1");
    expect(at("--deny-tool")).toBe("*");
    expect(at("--mode")).toBe("ask");
    expect(at("--timeout")).toBe("60");
    expect(at("--cd")).toBe(realpathSync(dir));
    expect(calls[0]?.env).toEqual({ PATH: "/bin" });
  });
});
