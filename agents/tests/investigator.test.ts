import { describe, expect, it, vi } from "vitest";
import { SandboxError } from "../src/execution/types.js";
import { checkEndpoints } from "../src/investigator/index.js";
import { classify, InvestigationStopped } from "../src/investigator/ledger.js";
import {
  contextFor,
  FakeExecutor,
  ledgerFor,
  MemoryJournal,
  manifestFor,
  type Outcome,
  SIGNATURE,
  sha,
} from "./support/investigation.js";

const good = sha(1);
const bad = sha(2);
const manifest = manifestFor([good, bad]);

describe("classify", () => {
  const failed = {
    operation: "repro" as const,
    exitCode: 1,
    signal: null,
    timedOut: false,
    output: `x ${SIGNATURE} y`,
    outputTruncated: false,
  };
  it.each([
    ["a clean pass", { exitCode: 0, output: "" }, "good"],
    ["a pass that mentions the signature", { exitCode: 0 }, "good"],
    ["the expected failure", {}, "bad"],
    ["another failure", { output: "TypeError" }, "skip"],
    ["a timeout, even with the signature", { exitCode: null, timedOut: true }, "skip"],
    ["an out-of-memory kill, even with the signature", { exitCode: 137 }, "skip"],
    ["a signal, even with the signature", { exitCode: null, signal: "SIGSEGV" }, "skip"],
    ["a command that cannot run", { exitCode: 127 }, "skip"],
    ["a failed build, even with the signature", { operation: "build" as const }, "skip"],
  ])("treats %s as expected", (_name, change, result) => {
    expect(classify({ ...failed, ...change }, SIGNATURE)?.result).toBe(result);
  });
  it("lets a successful build continue to the repro", () => {
    expect(classify({ ...failed, operation: "build", exitCode: 0 }, SIGNATURE)).toBeUndefined();
  });
});

describe("checkEndpoints", () => {
  const check = (script: (commit: string, previous: number) => Outcome) => {
    const executor = new FakeExecutor(script);
    return { executor, check: checkEndpoints(ledgerFor(executor, manifest), manifest) };
  };

  it("needs two passes at good and two expected failures at bad, each from a fresh build", async () => {
    const run = check((commit) => (commit === good ? "pass" : "fail"));
    expect(await run.check).toEqual({ reproducible: true });
    expect(run.executor.repros).toEqual([good, good, bad, bad]);
    expect(run.executor.discarded).toEqual([good, good, bad, bad]);
  });

  const at =
    (target: string, ...outcomes: Outcome[]) =>
    (commit: string, previous: number): Outcome =>
      commit === target
        ? outcomes[Math.min(previous, outcomes.length - 1)]
        : commit === good
          ? "pass"
          : "fail";
  it.each([
    ["the good commit fails", at(good, "fail"), "invalid"],
    ["the bad commit passes", at(bad, "pass"), "invalid"],
    ["the bad commit fails for another reason", at(bad, "unrelated"), "invalid"],
    ["the good commit does not build", at(good, "build"), "untestable"],
    ["the bad commit times out", at(bad, "timeout"), "untestable"],
    ["the repro command is missing", at(good, "missing-command"), "untestable"],
    ["the sandbox rejects the commit", at(bad, "setup"), "untestable"],
    ["the good commit passes once", at(good, "pass", "fail"), "flaky"],
    ["the bad commit fails once", at(bad, "fail", "pass"), "flaky"],
    // A timeout or other skip says the commit could not be judged, not that results contradict.
    ["one bad run times out", at(bad, "fail", "timeout"), "untestable"],
    ["one good run times out", at(good, "pass", "timeout"), "untestable"],
    ["a timeout comes first", at(bad, "timeout", "fail"), "untestable"],
    ["the good commit builds once", at(good, "pass", "build"), "untestable"],
    ["the bad failure is unrelated once", at(bad, "fail", "unrelated"), "untestable"],
    ["different skips repeat", at(good, "build", "timeout"), "untestable"],
    ["a usable pass contradicts the expected failure", at(bad, "pass", "fail"), "flaky"],
  ])("stops when %s", async (_name, script, verdict) => {
    expect(await check(script).check).toMatchObject({ reproducible: false, verdict });
  });
});

describe("Ledger", () => {
  const pass = () => new FakeExecutor(() => "pass");

  it("never repeats a saved observation, including after a restart", async () => {
    const executor = pass();
    const journal = new MemoryJournal();
    const first = await ledgerFor(executor, manifest, journal).observe(good, 1);
    expect(await ledgerFor(executor, manifest, journal).observe(good, 1)).toEqual(first);
    expect(executor.repros).toEqual([good]);
  });

  it("retries an unavailable sandbox once and other sandbox errors never", async () => {
    const executor = pass();
    executor.failNext = [new SandboxError("unavailable", "down")];
    expect((await ledgerFor(executor, manifest).observe(good, 1)).result).toBe("good");
    expect(executor.executions).toBe(3);

    for (const [errors, calls] of [
      [[new SandboxError("unavailable", "down"), new SandboxError("unavailable", "down")], 2],
      [[new SandboxError("unsupported_runtime", "no image")], 1],
    ] as const) {
      const broken = pass();
      broken.failNext = [...errors];
      const ledger = ledgerFor(broken, manifest);
      await expect(ledger.observe(good, 1)).rejects.toThrow(SandboxError);
      expect(broken.executions).toBe(calls);
      expect(ledger.all).toEqual([]);
    }
  });

  it("records nothing when cancelled or out of case time", async () => {
    const cancelled = ledgerFor(new FakeExecutor(() => "cancel"), manifest);
    await expect(cancelled.observe(good, 1)).rejects.toMatchObject({ why: "cancelled" });
    expect(cancelled.all).toEqual([]);

    const controller = new AbortController();
    controller.abort();
    const aborted = pass();
    const context = contextFor({ signal: controller.signal });
    await expect(ledgerFor(aborted, manifest, undefined, context).observe(good, 1)).rejects.toThrow(
      InvestigationStopped,
    );
    expect(aborted.executions).toBe(0);
  });

  it("does not blame the commit when the case deadline cuts a job short", async () => {
    const deadlineMs = Date.now() + 1000;
    const executor = new FakeExecutor(() => "timeout");
    const ledger = ledgerFor(executor, manifest, undefined, contextFor({ deadlineMs }));
    const run = executor.execute;
    executor.execute = async (job, context) => {
      const result = await run(job, context);
      if (job.operation === "repro") vi.spyOn(Date, "now").mockReturnValue(deadlineMs);
      return result;
    };
    await expect(ledger.observe(good, 1)).rejects.toMatchObject({ why: "deadline" });
    vi.restoreAllMocks();
    expect(ledger.all).toEqual([]);
  });

  it("rejects evidence from another commit or environment", async () => {
    for (const change of [{ commit: bad }, { environment: "f".repeat(64) }, { exitCode: 1 }]) {
      const executor = pass();
      const { get } = executor.evidence;
      executor.evidence.get = async (ref) => ({ ...(await get(ref)), ...change });
      await expect(ledgerFor(executor, manifest).observe(good, 1)).rejects.toThrow(/Evidence/);
    }
  });

  it("rejects damaged or duplicated saved state", async () => {
    const journal = new MemoryJournal();
    await ledgerFor(pass(), manifest, journal).observe(good, 1);
    const { observations } = journal.read();
    journal.commit({
      schemaVersion: 1,
      bisectLog: null,
      observations: [...observations, ...observations],
    });
    expect(() => ledgerFor(pass(), manifest, journal)).toThrow(/repeats/);
    journal.commit({ schemaVersion: 2, bisectLog: null, observations });
    expect(() => ledgerFor(pass(), manifest, journal)).toThrow();
  });
});
