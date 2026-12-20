import { describe, expect, it } from "vitest";
import {
  BudgetError,
  type BudgetLimits,
  BudgetState,
  emptyBudget,
  estimatedSpendMicros,
  reserve,
  settle,
  spendLabel,
  spentMicros,
} from "../src/runtime/budget.js";

const limits: BudgetLimits = {
  runMicros: 1_000,
  caseMicros: 400,
  providerMicros: { tirion: 600, omega: 300 },
  backupMicros: 100,
};

const call = (callId: string, over: Partial<Parameters<typeof reserve>[2]> = {}) => ({
  callId,
  caseId: "case-1",
  provider: "tirion" as const,
  maxMicros: 100,
  ...over,
});

const code = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(BudgetError);
    return (error as BudgetError).code;
  }
  return undefined;
};

describe("budget ledger", () => {
  it("starts empty with zero spend", () => {
    expect(emptyBudget()).toEqual({ calls: [] });
    expect(spentMicros(emptyBudget())).toBe(0);
  });

  it("reserves a same-case retry while usage is unknown, but blocks other cases", () => {
    const outstanding = reserve(emptyBudget(), limits, call("call-1"));
    const retry = reserve(outstanding, limits, call("call-2"));
    expect(retry.calls.map((entry) => entry.actualMicros)).toEqual([null, null]);
    expect(() => reserve(retry, limits, call("call-3", { caseId: "other" }))).toThrow(
      /outstanding/i,
    );
  });

  it("reserves, reports unknown spend while outstanding, then settles", () => {
    const reserved = reserve(emptyBudget(), limits, call("call-1"));
    expect(reserved.calls).toEqual([
      {
        callId: "call-1",
        caseId: "case-1",
        provider: "tirion",
        reservedMicros: 100,
        actualMicros: null,
      },
    ]);
    expect(spentMicros(reserved)).toBeNull();
    const settled = settle(reserved, "call-1", 40);
    expect(spentMicros(settled)).toBe(40);
  });

  it("does not mutate inputs and returns frozen snapshots", () => {
    const start = emptyBudget();
    const reserved = reserve(start, limits, call("call-1"));
    expect(start.calls).toHaveLength(0);
    const before = JSON.stringify(reserved);
    const settled = settle(reserved, "call-1", 10);
    expect(JSON.stringify(reserved)).toBe(before);
    expect(Object.isFrozen(settled)).toBe(true);
    expect(Object.isFrozen(settled.calls[0])).toBe(true);
  });

  it("round-trips through JSON and the schema", () => {
    const state = settle(reserve(emptyBudget(), limits, call("call-1")), "call-1", 7);
    const restored = BudgetState.parse(JSON.parse(JSON.stringify(state)));
    expect(restored).toEqual(state);
    expect(spentMicros(restored)).toBe(7);
    const next = reserve(restored, limits, call("call-2"));
    expect(next.calls).toHaveLength(2);
  });

  it("allows an unknown retry only for its case", () => {
    const reserved = reserve(emptyBudget(), limits, call("call-1"));
    expect(code(() => reserve(reserved, limits, call("call-2", { caseId: "other" })))).toBe(
      "outstanding",
    );
    const next = reserve(settle(reserved, "call-1", 10), limits, call("call-2"));
    expect(next.calls).toHaveLength(2);
  });

  it("rejects duplicate call IDs, even after settlement", () => {
    const settled = settle(reserve(emptyBudget(), limits, call("call-1")), "call-1", 1);
    expect(code(() => reserve(settled, limits, call("call-1")))).toBe("duplicate_call");
  });

  it("settles idempotently and refuses a different amount", () => {
    const settled = settle(reserve(emptyBudget(), limits, call("call-1")), "call-1", 25);
    expect(settle(settled, "call-1", 25)).toEqual(settled);
    expect(code(() => settle(settled, "call-1", 26))).toBe("settled_mismatch");
    expect(spentMicros(settled)).toBe(25);
  });

  it("settles a marked estimate that counts against limits but is never reported as spend", () => {
    const estimated = settle(reserve(emptyBudget(), limits, call("call-1")), "call-1", 30, {
      estimated: true,
    });
    expect(estimated.calls[0]).toMatchObject({ actualMicros: 30, estimated: true });
    expect(spentMicros(estimated)).toBeNull();
    expect(estimatedSpendMicros(estimated)).toBe(30);
    expect(spendLabel(estimated)).toBe("30 (estimated)");
    // Settled, so the next call may reserve; the estimate still counts toward the case limit.
    let state = reserve(estimated, limits, call("call-2", { maxMicros: 370 }));
    expect(code(() => reserve(estimated, limits, call("call-3", { maxMicros: 371 })))).toBe(
      "case_limit",
    );
    state = settle(state, "call-2", 10);
    expect(spendLabel(state)).toBe("40 (estimated)");
    expect(BudgetState.parse(JSON.parse(JSON.stringify(state)))).toEqual(state);
    // Idempotent only for the same amount and the same kind of settlement.
    expect(settle(estimated, "call-1", 30, { estimated: true })).toEqual(estimated);
    expect(code(() => settle(estimated, "call-1", 30))).toBe("settled_mismatch");
    const proven = settle(reserve(emptyBudget(), limits, call("call-1")), "call-1", 30);
    expect(code(() => settle(proven, "call-1", 30, { estimated: true }))).toBe("settled_mismatch");
    expect(spendLabel(proven)).toBe("30");
    expect(spendLabel(reserve(emptyBudget(), limits, call("call-1")))).toBe("unknown");
    const outstanding = { calls: [{ ...estimated.calls[0], actualMicros: null }] };
    expect(code(() => spentMicros(outstanding as never))).toBe("invalid_state");
  });

  it("rejects settling an unknown call", () => {
    expect(code(() => settle(emptyBudget(), "call-9", 1))).toBe("unknown_call");
  });

  it("counts actual cost, not reservation, once settled", () => {
    let state = emptyBudget();
    for (const n of [1, 2, 3, 4]) {
      state = reserve(state, limits, call(`call-${n}`, { maxMicros: 90, caseId: `case-${n}` }));
      state = settle(state, `call-${n}`, 10);
    }
    expect(spentMicros(state)).toBe(40);
  });

  it("enforces run limit with backup withheld", () => {
    // Usable run budget is 1000 - 100 = 900.
    let state = emptyBudget();
    for (const [n, provider] of [
      [1, "tirion"],
      [2, "tirion"],
      [3, "omega"],
    ] as const) {
      state = reserve(
        state,
        limits,
        call(`call-${n}`, { caseId: `case-${n}`, provider, maxMicros: 300 }),
      );
      state = settle(state, `call-${n}`, 300);
    }
    expect(code(() => reserve(state, limits, call("call-4", { caseId: "case-4" })))).toBe(
      "run_limit",
    );
    const roomy = {
      ...limits,
      backupMicros: 0,
      providerMicros: { tirion: 900, omega: 300 },
    };
    expect(reserve(state, roomy, call("call-4", { caseId: "case-4" })).calls).toHaveLength(4);
  });

  it("enforces case and provider limits", () => {
    let state = reserve(emptyBudget(), limits, call("call-1", { maxMicros: 300 }));
    state = settle(state, "call-1", 300);
    expect(code(() => reserve(state, limits, call("call-2", { maxMicros: 101 })))).toBe(
      "case_limit",
    );
    expect(reserve(state, limits, call("call-2", { maxMicros: 100 })).calls).toHaveLength(2);
    // Other case, same provider: 300 + 301 > 600.
    expect(
      code(() => reserve(state, limits, call("call-3", { caseId: "case-2", maxMicros: 301 }))),
    ).toBe("provider_limit");
    // Omega has its own limit.
    expect(
      code(() =>
        reserve(
          state,
          limits,
          call("call-4", { caseId: "case-2", provider: "omega", maxMicros: 301 }),
        ),
      ),
    ).toBe("provider_limit");
  });

  it("keeps the actual cost of an overrun and blocks all future reservations", () => {
    const reserved = reserve(emptyBudget(), limits, call("call-1", { maxMicros: 50 }));
    const over = settle(reserved, "call-1", 75);
    expect(over.calls[0]?.actualMicros).toBe(75);
    expect(over.calls[0]?.reservedMicros).toBe(50);
    expect(spentMicros(over)).toBe(75);
    expect(code(() => reserve(over, limits, call("call-2", { caseId: "case-2" })))).toBe("overrun");
    // Even with a huge limit.
    const huge = { ...limits, runMicros: 10_000, caseMicros: 10_000 };
    expect(code(() => reserve(over, huge, call("call-2")))).toBe("overrun");
    // Settling again is still idempotent and the block survives JSON.
    const restored = BudgetState.parse(JSON.parse(JSON.stringify(settle(over, "call-1", 75))));
    expect(code(() => reserve(restored, huge, call("call-2")))).toBe("overrun");
  });

  it("rejects bad calls", () => {
    const s = emptyBudget();
    for (const bad of [
      call("call-1", { maxMicros: 0 }),
      call("call-1", { maxMicros: -1 }),
      call("call-1", { maxMicros: 1.5 }),
      call("call-1", { maxMicros: Number.NaN }),
      call("call-1", { maxMicros: Number.POSITIVE_INFINITY }),
      call("call-1", { maxMicros: Number.MAX_SAFE_INTEGER + 1 }),
      call("bad id"),
      call(""),
      call("call-1", { caseId: "" }),
      call("call-1", { provider: "openai" as never }),
      { ...call("call-1"), extra: 1 },
    ]) {
      expect(code(() => reserve(s, limits, bad))).toBe("invalid_call");
    }
  });

  it("rejects bad limits", () => {
    const s = emptyBudget();
    for (const bad of [
      { ...limits, runMicros: -1 },
      { ...limits, caseMicros: 1.5 },
      { ...limits, backupMicros: Number.NaN },
      { ...limits, providerMicros: { tirion: 1, omega: -1 } },
      { ...limits, backupMicros: 2_000 },
      { ...limits, providerMicros: { tirion: 1 } },
      { runMicros: 1 },
    ]) {
      expect(code(() => reserve(s, bad as BudgetLimits, call("call-1")))).toBe("invalid_limits");
    }
  });

  it("rejects bad settlement amounts and IDs", () => {
    const reserved = reserve(emptyBudget(), limits, call("call-1"));
    for (const bad of [
      -1,
      0.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(code(() => settle(reserved, "call-1", bad))).toBe("invalid_amount");
    }
    expect(code(() => settle(reserved, "bad id", 1))).toBe("invalid_call");
    expect(spentMicros(reserved)).toBeNull();
  });

  it("rejects overflow", () => {
    const big = {
      runMicros: Number.MAX_SAFE_INTEGER,
      caseMicros: Number.MAX_SAFE_INTEGER,
      providerMicros: { tirion: Number.MAX_SAFE_INTEGER, omega: Number.MAX_SAFE_INTEGER },
      backupMicros: 0,
    };
    let state = reserve(
      emptyBudget(),
      big,
      call("call-1", { maxMicros: Number.MAX_SAFE_INTEGER - 1 }),
    );
    state = settle(state, "call-1", Number.MAX_SAFE_INTEGER - 1);
    expect(code(() => reserve(state, big, call("call-2", { maxMicros: 2 })))).toBe("overflow");

    let small = reserve(emptyBudget(), big, call("call-1", { maxMicros: 1 }));
    small = settle(small, "call-1", 1);
    small = reserve(small, big, call("call-2", { maxMicros: 1 }));
    expect(code(() => settle(small, "call-2", Number.MAX_SAFE_INTEGER))).toBe("overflow");
  });

  it("rejects malformed or tampered snapshots", () => {
    const good = reserve(emptyBudget(), limits, call("call-1"));
    const entry = good.calls[0];
    const bads: unknown[] = [
      null,
      {},
      { calls: "x" },
      { calls: [], extra: 1 },
      { calls: [{ ...entry, reservedMicros: 0 }] },
      { calls: [{ ...entry, actualMicros: -1 }] },
      { calls: [{ ...entry, provider: "x" }] },
      { calls: [entry, entry] },
      {
        calls: [
          { ...entry, callId: "call-a" },
          { ...entry, callId: "call-b", caseId: "other" },
        ],
      },
      {
        calls: [
          { ...entry, actualMicros: 200 },
          { ...entry, callId: "call-2", actualMicros: 1 },
        ],
      },
    ];
    for (const bad of bads) {
      expect(code(() => spentMicros(bad as BudgetState))).toBe("invalid_state");
      expect(code(() => reserve(bad as BudgetState, limits, call("call-9")))).toBe("invalid_state");
      expect(code(() => settle(bad as BudgetState, "call-1", 1))).toBe("invalid_state");
    }
  });
});
