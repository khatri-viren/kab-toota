import { readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { z } from "zod";
import { id, RegressionCase } from "../../../contracts/index.js";
import { assertFrozen, type FrozenPredictions } from "./freeze.js";

export const Label = z.strictObject({
  caseId: id,
  introducedBy: RegressionCase.shape.good,
  evidence: z.string().trim().min(1).max(512),
});
export type Label = z.infer<typeof Label>;

export const AnswerKey = z.strictObject({
  schemaVersion: z.literal(1),
  labels: z.array(Label).superRefine((labels, context) => {
    const seen = new Set<string>();
    for (const { caseId } of labels) {
      if (seen.has(caseId)) context.addIssue(`Duplicate label for case ${caseId}`);
      seen.add(caseId);
    }
  }),
});

/**
 * Load the answer key. `frozen` is required so the key cannot be opened before predictions are
 * frozen; `forbiddenRoots` lists every agent-visible directory (cases, runs, reports, contracts).
 */
export function loadLabels(
  file: string,
  { frozen, forbiddenRoots }: { frozen: FrozenPredictions; forbiddenRoots: string[] },
): Label[] {
  assertFrozen(frozen);
  if (forbiddenRoots.length === 0) throw new Error("forbiddenRoots must not be empty");
  const target = realpathSync.native(file);
  // A link inside a visible root exposes the key even when its target is elsewhere.
  const link = join(realpathSync.native(dirname(file)), basename(file));
  for (const root of forbiddenRoots) {
    const real = realpathIfExists(root);
    if (real !== undefined && (isInside(real, target) || isInside(real, link))) {
      throw new Error(`Answer key is inside agent-visible directory ${root}`);
    }
  }
  return AnswerKey.parse(JSON.parse(readFileSync(target, "utf8"))).labels;
}

// A root that does not exist yet (e.g. reports/) cannot contain the key.
function realpathIfExists(path: string): string | undefined {
  try {
    return realpathSync.native(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
