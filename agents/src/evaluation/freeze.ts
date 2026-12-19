import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  linkSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { z } from "zod";
import {
  InvestigationResult,
  id,
  RegressionCase,
  VerificationResult,
} from "../../../contracts/index.js";

const digest = z.string().regex(/^[a-f0-9]{64}$/);

export const Prediction = z.strictObject({
  ...InvestigationResult.shape,
  patch: z.strictObject({ test: digest, implementation: digest }).optional(),
  repair: VerificationResult.shape.decision.nullable(),
  costMicros: z.int().nonnegative().nullable(),
  demo: z.boolean(),
});
export type Prediction = z.infer<typeof Prediction>;

const Payload = z
  .strictObject({
    schemaVersion: z.literal(1),
    runId: id,
    executionSha: RegressionCase.shape.good,
    frozenAt: z.iso.datetime(),
    predictions: z.array(Prediction),
  })
  .superRefine((payload, context) => {
    const seen = new Set<string>();
    for (const { caseId, runId } of payload.predictions) {
      if (seen.has(caseId)) context.addIssue(`Duplicate prediction for case ${caseId}`);
      if (runId !== payload.runId) context.addIssue(`Case ${caseId} belongs to run ${runId}`);
      seen.add(caseId);
    }
  });
const Envelope = z.strictObject({ sha256: digest, payload: z.unknown() });

declare const verified: unique symbol;
/** Only readFrozen produces this; scoring rejects anything else at runtime as well. */
export type FrozenPredictions = z.infer<typeof Payload> & {
  readonly sha256: string;
  readonly [verified]: true;
};
const issued = new WeakSet<object>();

/** Write predictions once. Throws EEXIST if the file is already there. Returns the digest. */
export function freezePredictions(
  file: string,
  input: { runId: string; executionSha: string; predictions: Prediction[] },
): string {
  const payload = Payload.parse({
    schemaVersion: 1,
    ...input,
    frozenAt: new Date().toISOString(),
  });
  const sha256 = hash(payload);
  const tmp = `${file}.${randomBytes(8).toString("hex")}.tmp`;
  const fd = openSync(tmp, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, `${JSON.stringify({ sha256, payload }, null, 2)}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    // Unlike rename, link fails if the target exists, so a freeze can never be replaced.
    linkSync(tmp, file);
  } finally {
    unlinkSync(tmp);
  }
  return sha256;
}

/** Read and verify a freeze. The result is immutable and is the only value score() accepts. */
export function readFrozen(file: string): FrozenPredictions {
  const envelope = Envelope.parse(JSON.parse(readFileSync(file, "utf8")));
  // Hash the stored payload, not the parsed one: parsing trims text and would hide edits.
  if (hash(envelope.payload) !== envelope.sha256) {
    throw new Error(`Frozen predictions digest mismatch: ${file}`);
  }
  const frozen = deepFreeze({
    ...Payload.parse(envelope.payload),
    sha256: envelope.sha256,
  }) as FrozenPredictions;
  issued.add(frozen);
  return frozen;
}

export function assertFrozen(value: FrozenPredictions): void {
  if (!issued.has(value)) throw new Error("Predictions must come from readFrozen");
}

function hash(payload: unknown): string {
  return createHash("sha256").update(canonical(payload)).digest("hex");
}

/** JSON with sorted keys, so key order and whitespace do not affect the digest. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}
