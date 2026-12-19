import { join, resolve } from "node:path";
import { expect, it } from "vitest";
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
