// Immutable, serializable spend ledger (docs/PLAN.md §11, §13, §14).
//
// Pure functions only: no disk, clock or network. Callers commit the returned
// snapshot through the journal. All amounts are integer micro-dollars.
//
// Rules:
// - reserve() books the worst allowed cost of a paid call before it starts. One
//   reservation may be outstanding at a time; while it is (usage pending or
//   unknown) every other reserve() is refused.
// - settle() records the actual cost. Re-settling with the same amount is a no-op;
//   a different amount is refused. Settled calls count their actual cost, not the
//   reservation.
// - If a call cost more than it reserved, the actual cost is kept and no further
//   reservation is ever accepted ("overrun").
// - A call may be settled at a caller-supplied estimate, marked `estimated: true`, when its
//   charge cannot be proven (subscription usage). It counts like a settled cost for every
//   limit, but spentMicros() reports no actual spend while any estimate is in the ledger.
// - limits.backupMicros is withheld: primary calls may use at most
//   runMicros - backupMicros in total.
//
// Limits: the ledger cannot tell an unknown outcome from a pending one; an
// outstanding reservation blocks until the caller reconciles it and settles it.
// Settle with the best known cost, never a guess below it. Backup spend is not
// tracked separately here. Every call is validated, so a tampered snapshot throws.

import { z } from "zod";
import { id } from "../../../contracts/index.js";

export type BudgetLimits = {
  runMicros: number;
  caseMicros: number;
  providerMicros: { tirion: number; omega: number };
  backupMicros: number;
};

export type BudgetErrorCode =
  | "invalid_state"
  | "invalid_limits"
  | "invalid_call"
  | "invalid_amount"
  | "outstanding"
  | "overrun"
  | "duplicate_call"
  | "unknown_call"
  | "settled_mismatch"
  | "overflow"
  | "run_limit"
  | "case_limit"
  | "provider_limit";

export class BudgetError extends Error {
  readonly code: BudgetErrorCode;

  constructor(code: BudgetErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "BudgetError";
    this.code = code;
  }
}

const micros = z.int().nonnegative();
const provider = z.enum(["tirion", "omega"]);

const record = z.strictObject({
  callId: id,
  caseId: id,
  provider,
  reservedMicros: z.int().positive(),
  /** null while the call is outstanding (pending or unknown usage). */
  actualMicros: micros.nullable(),
  /** Present only when actualMicros is an estimate rather than a proven charge. */
  estimated: z.literal(true).optional(),
});

export const BudgetState = z.strictObject({ calls: z.array(record) }).superRefine((state, ctx) => {
  const seen = new Set<string>();
  let total = 0;
  state.calls.forEach((call, i) => {
    const fail = (message: string): void => {
      ctx.addIssue({ code: "custom", message, path: ["calls", i] });
    };
    if (seen.has(call.callId)) fail("duplicate call ID");
    seen.add(call.callId);
    total += call.actualMicros ?? call.reservedMicros;
    if (!Number.isSafeInteger(total)) fail("total overflows a safe integer");
    const last = i === state.calls.length - 1;
    const unresolvedCase = state.calls
      .slice(0, i)
      .find((previous) => previous.actualMicros === null)?.caseId;
    if (call.actualMicros === null && unresolvedCase && unresolvedCase !== call.caseId) {
      fail("outstanding calls must belong to one case");
    }
    if (call.actualMicros === null && call.estimated) fail("an outstanding call has no estimate");
    if (call.actualMicros !== null && call.actualMicros > call.reservedMicros && !last) {
      fail("no call may follow an overrun");
    }
  });
});
export type BudgetState = z.infer<typeof BudgetState>;

type CallRecord = BudgetState["calls"][number];

function checkState(state: unknown): BudgetState {
  const parsed = BudgetState.safeParse(state);
  if (!parsed.success) {
    throw new BudgetError("invalid_state", `Invalid budget state: ${parsed.error.message}`, {
      cause: parsed.error,
    });
  }
  return parsed.data;
}

function checkLimits(limits: unknown): BudgetLimits {
  const schema = z.strictObject({
    runMicros: micros,
    caseMicros: micros,
    providerMicros: z.strictObject({ tirion: micros, omega: micros }),
    backupMicros: micros,
  });
  const parsed = schema.safeParse(limits);
  if (!parsed.success) {
    throw new BudgetError("invalid_limits", `Invalid budget limits: ${parsed.error.message}`, {
      cause: parsed.error,
    });
  }
  if (parsed.data.backupMicros > parsed.data.runMicros) {
    throw new BudgetError("invalid_limits", "backupMicros exceeds runMicros");
  }
  return parsed.data;
}

function freeze(state: BudgetState): BudgetState {
  for (const call of state.calls) Object.freeze(call);
  Object.freeze(state.calls);
  return Object.freeze(state);
}

/** What a call counts for: its actual cost once settled, else its reservation. */
const committed = (call: CallRecord): number => call.actualMicros ?? call.reservedMicros;

function sum(calls: readonly CallRecord[], extra: number): number {
  let total = extra;
  for (const call of calls) total += committed(call);
  if (!Number.isSafeInteger(total)) throw new BudgetError("overflow", "Budget total overflows");
  return total;
}

export function emptyBudget(): BudgetState {
  return freeze({ calls: [] });
}

export function reserve(
  state: BudgetState,
  limits: BudgetLimits,
  call: {
    callId: string;
    caseId: string;
    provider: "tirion" | "omega";
    maxMicros: number;
  },
): BudgetState {
  const current = checkState(state);
  const lim = checkLimits(limits);
  const parsed = record
    .omit({ reservedMicros: true, actualMicros: true })
    .extend({ maxMicros: z.int().positive() })
    .safeParse(call);
  if (!parsed.success) {
    throw new BudgetError("invalid_call", `Invalid call: ${parsed.error.message}`, {
      cause: parsed.error,
    });
  }
  const next = parsed.data;

  if (current.calls.some((c) => c.callId === next.callId)) {
    throw new BudgetError("duplicate_call", `Call ${next.callId} already exists`);
  }
  if (current.calls.some((c) => c.actualMicros !== null && c.actualMicros > c.reservedMicros)) {
    throw new BudgetError("overrun", "A call exceeded its reservation; no further calls allowed");
  }
  if (current.calls.some((c) => c.actualMicros === null && c.caseId !== next.caseId)) {
    throw new BudgetError(
      "outstanding",
      "An outstanding unknown reservation blocks calls for other cases",
    );
  }

  const total = sum(current.calls, next.maxMicros);
  if (total > lim.runMicros - lim.backupMicros) {
    throw new BudgetError("run_limit", "Reservation exceeds run budget after backup withheld");
  }
  const forCase = sum(
    current.calls.filter((c) => c.caseId === next.caseId),
    next.maxMicros,
  );
  if (forCase > lim.caseMicros) {
    throw new BudgetError("case_limit", `Reservation exceeds budget for case ${next.caseId}`);
  }
  const forProvider = sum(
    current.calls.filter((c) => c.provider === next.provider),
    next.maxMicros,
  );
  if (forProvider > lim.providerMicros[next.provider]) {
    throw new BudgetError("provider_limit", `Reservation exceeds ${next.provider} budget`);
  }

  return freeze({
    calls: [
      ...current.calls,
      {
        callId: next.callId,
        caseId: next.caseId,
        provider: next.provider,
        reservedMicros: next.maxMicros,
        actualMicros: null,
      },
    ],
  });
}

export function settle(
  state: BudgetState,
  callId: string,
  actualMicros: number,
  options: { estimated?: boolean } = {},
): BudgetState {
  const estimated = options.estimated === true;
  const current = checkState(state);
  if (!id.safeParse(callId).success) {
    throw new BudgetError("invalid_call", "Invalid call ID");
  }
  if (!micros.safeParse(actualMicros).success) {
    throw new BudgetError("invalid_amount", "actualMicros must be a non-negative safe integer");
  }
  const index = current.calls.findIndex((c) => c.callId === callId);
  const existing = current.calls[index];
  if (existing === undefined) {
    throw new BudgetError("unknown_call", `Call ${callId} was never reserved`);
  }
  if (existing.actualMicros !== null) {
    const same =
      existing.actualMicros === actualMicros && (existing.estimated === true) === estimated;
    if (same) return freeze(current);
    throw new BudgetError(
      "settled_mismatch",
      `Call ${callId} already settled at ${existing.actualMicros}, not ${actualMicros}`,
    );
  }
  const settled = estimated ? { actualMicros, estimated: true as const } : { actualMicros };
  const calls = current.calls.map((c, i) => (i === index ? { ...c, ...settled } : c));
  sum(calls, 0); // overflow check
  return freeze({ calls });
}

/** Total actual spend, or null while any reservation is outstanding or any cost is estimated. */
export function spentMicros(state: BudgetState): number | null {
  const current = checkState(state);
  if (current.calls.some((c) => c.actualMicros === null || c.estimated)) return null;
  return sum(current.calls, 0);
}

/** Total including estimates, or null while any reservation is outstanding. */
export function estimatedSpendMicros(state: BudgetState): number | null {
  const current = checkState(state);
  if (current.calls.some((c) => c.actualMicros === null)) return null;
  return sum(current.calls, 0);
}

/** Human summary of spend: the actual total, an estimate, or unknown. */
export function spendLabel(state: BudgetState): string {
  const actual = spentMicros(state);
  if (actual !== null) return String(actual);
  const estimate = estimatedSpendMicros(state);
  return estimate === null ? "unknown" : `${estimate} (estimated)`;
}
