import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { id, RegressionCase } from "../../../contracts/index.js";

/** Load `<casesDir>/<caseId>.json`. Unknown fields, such as an answer key, fail the load. */
export function loadCase(casesDir: string, caseId: string): RegressionCase {
  return loadManifest(casesDir, caseId, `${caseId}.json`);
}

/** Load every manifest in file-name order. Any invalid or unexpected file fails the whole load. */
export function loadCases(casesDir: string): RegressionCase[] {
  requireDirectory(casesDir);
  return readdirSync(casesDir, { withFileTypes: true })
    .filter((entry) => entry.name !== "README.md" && entry.name !== ".DS_Store")
    .filter((entry) => !entry.isDirectory() || entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .sort()
    .map((name) => {
      if (!name.endsWith(".json")) throw new Error(`Unexpected file in cases directory: ${name}`);
      return loadManifest(casesDir, name.slice(0, -".json".length), name);
    });
}

/** Directory of external repro files, mounted read-only at /case, if the case has one. */
export function caseFilesDir(casesDir: string, caseId: string): string | undefined {
  id.parse(caseId);
  requireDirectory(casesDir);
  const dir = join(casesDir, caseId);
  if (lstatSync(dir, { throwIfNoEntry: false }) === undefined) return undefined;
  requireDirectory(dir);
  return dir;
}

function loadManifest(casesDir: string, caseId: string, name: string): RegressionCase {
  try {
    id.parse(caseId);
    requireDirectory(casesDir);
    const file = join(casesDir, name);
    if (!lstatSync(file).isFile()) throw new Error("not a regular file");
    const manifest = RegressionCase.parse(JSON.parse(readFileSync(file, "utf8")));
    if (manifest.caseId !== caseId) throw new Error(`caseId is ${manifest.caseId}`);
    if (manifest.good === manifest.bad) throw new Error("good and bad are the same commit");
    return manifest;
  } catch (error) {
    throw new Error(`Invalid case ${name}: ${(error as Error).message}`, { cause: error });
  }
}

// lstat does not follow links, so a symlinked directory is refused too.
function requireDirectory(dir: string): void {
  if (!lstatSync(dir).isDirectory()) throw new Error(`Not a real directory: ${dir}`);
}
