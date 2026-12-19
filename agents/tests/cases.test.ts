import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { caseFilesDir, loadCases } from "../src/evaluation/cases.js";
import { DEFAULT_IMAGES } from "../src/execution/executor.js";

const cases = loadCases("cases");

it("has valid committed cases", () => {
  expect(cases.length).toBeGreaterThan(0);
});

it.each(cases)("$caseId is runnable as committed", (manifest) => {
  expect(DEFAULT_IMAGES).toHaveProperty([manifest.runtime]);
  const dir = caseFilesDir("cases", manifest.caseId);
  const repro = manifest.repro.find((part) => part.startsWith("/case/"))?.slice("/case/".length);
  if (!dir || !repro) throw new Error("The repro must be an external file under /case");
  expect(readdirSync(dir)).toContain(repro);
  // A signature that the repro cannot print would turn every failure into a skip.
  expect(readFileSync(join(dir, repro), "utf8")).toContain(manifest.failureSignature);
});
