import { join, resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { within } from "../src/execution/files.js";
import { gitExecutable } from "../src/git/command.js";

it("keeps resolved paths inside their base", () => {
  const base = resolve("agents/state");
  expect(within(base)).toBe(base);
  expect(within(base, "results", "run-1")).toBe(join(base, "results", "run-1"));
  expect(within(base, "a/../b")).toBe(join(base, "b"));
  for (const outside of ["..", "../state-other", "/etc", "a/../../x"]) {
    expect(() => within(base, outside)).toThrow(/outside/);
  }
});

it("runs Git from an absolute system path", () => {
  expect(gitExecutable()).toMatch(/^\/.*\/git$/);
});

it("fails explicitly when no system Git is available instead of searching PATH", async () => {
  vi.resetModules();
  vi.doMock("node:fs", () => ({ existsSync: () => false }));
  try {
    const command = await import("../src/git/command.js");
    expect(() => command.gitExecutable()).toThrow(/Git not found/);
    await expect(command.git(["rev-parse", "HEAD"], { cwd: process.cwd() })).rejects.toMatchObject({
      code: "git_failed",
    });
  } finally {
    vi.doUnmock("node:fs");
    vi.resetModules();
  }
});
