import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { DockerExecutor } from "../../src/execution/executor.js";
import { qualifySuite } from "../../src/evaluation/suite.js";
import { gitExecutable } from "../../src/git/command.js";
import { contextFor, manifestFor } from "../support/investigation.js";

it("runs just the manifest bad suite and persists private minimal evidence", async () => {
  const root = mkdtempSync(join(tmpdir(), "suite-qualification-"));
  try {
    const work = join(root, "work");
    mkdirSync(work);
    const git = (...args: string[]) =>
      execFileSync(gitExecutable(), args, { cwd: work, encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    writeFileSync(join(work, "file"), "good");
    git("add", ".");
    git("-c", "user.name=test", "-c", "user.email=test@example.test", "commit", "-qm", "good");
    const good = git("rev-parse", "HEAD");
    writeFileSync(join(work, "file"), "bad");
    git("add", ".");
    git("-c", "user.name=test", "-c", "user.email=test@example.test", "commit", "-qm", "bad");
    const bad = git("rev-parse", "HEAD");
    const mirror = join(root, "mirror.git");
    execFileSync(gitExecutable(), ["clone", "-q", "--bare", work, mirror]);
    const manifest = manifestFor([good, bad]);
    const archived: string[] = [];
    const check = vi.fn(async (job: Parameters<DockerExecutor["check"]>[0]) => {
      const archive = join(root, "tree.tar");
      await job.tree(archive);
      archived.push(execFileSync("tar", ["-xOf", archive, "file"], { encoding: "utf8" }));
      return {
        exitCode: 1,
        durationMs: 27,
        timedOut: false,
        cancelled: false,
        signal: null,
        buildFailed: false,
        evidenceRefs: [],
      };
    });

    const evidence = await qualifySuite({
      manifest,
      mirror,
      stateDir: join(root, "private-state"),
      repoRoot: process.cwd(),
      context: contextFor({ runId: "suite-test", caseId: manifest.caseId }),
      executor: {
        check,
        hasPrefetchedDependencies: async () => true,
      } as Pick<DockerExecutor, "check" | "hasPrefetchedDependencies">,
    });

    expect(check).toHaveBeenCalledTimes(1);
    expect(check.mock.calls[0]?.[0]).toMatchObject({ commit: bad, operation: "suite", diffSha256: [] });
    expect(archived).toEqual(["bad"]);
    expect(evidence).toEqual({ commit: bad, exitCode: 1, durationMs: 27 });
    const evidenceFile = join(root, "private-state", "qualification", `suite-${manifest.caseId}.json`);
    expect(JSON.parse(readFileSync(evidenceFile, "utf8"))).toEqual(evidence);
    expect(readFileSync(evidenceFile, "utf8")).not.toMatch(/output|label|good/);
    expect(statSync(evidenceFile).mode & 0o777).toBe(0o600);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("refuses suite qualification without prefetched dependencies", async () => {
  const manifest = manifestFor(["1".repeat(40), "2".repeat(40)]);
  const check = vi.fn();
  await expect(
    qualifySuite({
      manifest,
      mirror: "unused",
      stateDir: join(tmpdir(), "unused-suite-state"),
      repoRoot: process.cwd(),
      context: contextFor({ caseId: manifest.caseId }),
      executor: {
        check: check as unknown as DockerExecutor["check"],
        hasPrefetchedDependencies: async () => false,
      } as Pick<DockerExecutor, "check" | "hasPrefetchedDependencies">,
    }),
  ).rejects.toThrow("already-prefetched dependencies");
  expect(check).not.toHaveBeenCalled();
});
