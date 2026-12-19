import { z } from "zod";
import { RegressionCase } from "../../../contracts/index.js";

const cases = z.array(RegressionCase);
const queueSchema = z.strictObject({ primary: cases.min(1), reserve: cases });
const progressSchema = z.array(z.string());
const timeSchema = z.number().int().nonnegative().safe();

function validateQueue(primary: unknown, reserve: unknown) {
  const queue = queueSchema.parse({ primary, reserve });
  const ids = [...queue.primary, ...queue.reserve].map((item) => item.caseId);
  if (new Set(ids).size !== ids.length) throw new Error("Duplicate case IDs");
  return queue;
}

export function freezeQueue(
  primary: RegressionCase[],
  reserve: RegressionCase[] = [],
): { primary: RegressionCase[]; reserve: RegressionCase[] } {
  return validateQueue(primary, reserve);
}

export function nextCase(
  queue: ReturnType<typeof freezeQueue>,
  completed: string[],
  elapsedMs: number,
  targetMs: number,
): RegressionCase | undefined {
  const validatedQueue = validateQueue(queue?.primary, queue?.reserve);
  const progress = progressSchema.parse(completed);
  const elapsed = timeSchema.parse(elapsedMs);
  const target = timeSchema.parse(targetMs);
  const all = [...validatedQueue.primary, ...validatedQueue.reserve];

  if (progress.length > all.length || progress.some((id, index) => id !== all[index]?.caseId))
    throw new Error("Completed cases must be an ordered queue prefix");
  if (progress.length < validatedQueue.primary.length)
    return validatedQueue.primary[progress.length];
  if (elapsed < target)
    return validatedQueue.reserve[progress.length - validatedQueue.primary.length];
  return undefined;
}
