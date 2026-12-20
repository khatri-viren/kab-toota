import { createHash } from "node:crypto";
import type { PatchProposal } from "../../../contracts/index.js";
import { FixerError, parseRepair, type RepairInput, repairPrompt } from "../fixer/index.js";
import type { TirionResult } from "../integrations/tirion/index.js";
import { BudgetError, type BudgetLimits, type BudgetState, reserve, settle } from "./budget.js";

export interface RepairDriver {
  id: string;
  limits: BudgetLimits;
  maxMicros: number;
  // Only a trusted adapter may supply a known charge or an estimate. Never read either from model
  // text. `estimated: true` marks `actualMicros` as the adapter's fixed estimate, not a charge.
  invoke(
    prompt: string,
    signal: AbortSignal,
  ): Promise<{ result: TirionResult; actualMicros: number | null; estimated?: boolean }>;
}

export interface RepairContext {
  driver: RepairDriver;
  deadlineMs: number;
  signal?: AbortSignal;
  state: { budget: BudgetState; artifacts: Record<string, string>; usageLimitReached?: boolean };
  checkpoint: () => void;
}

/** Commit intent before dispatch. Settled usage and the patch commit together with the stage result. */
export async function generateRepair(
  input: RepairInput,
  context: RepairContext,
): Promise<PatchProposal> {
  const { driver, state, deadlineMs } = context;
  const { runId, caseId, bad: base } = input.investigation;
  const failed = (reason: string): PatchProposal => ({
    schemaVersion: 1,
    runId,
    caseId,
    base,
    attempt: input.attempt,
    status: "failed",
    reason,
  });
  let prompt: string;
  try {
    prompt = repairPrompt(input);
  } catch (error) {
    if (!(error instanceof FixerError)) throw error;
    return failed("invalid_repair_input");
  }
  for (let retry = 0; retry <= 1; retry++) {
    if (context.state.usageLimitReached) return failed("tirion_usage_limit");
    const remaining = deadlineMs - Date.now();
    if (remaining <= 0 || context.signal?.aborted) return failed("cancelled_or_expired");
    const callId = createHash("sha256")
      .update(JSON.stringify([runId, caseId, input.attempt, retry]))
      .digest("hex");
    try {
      state.budget = reserve(state.budget, driver.limits, {
        callId,
        caseId,
        provider: "tirion",
        maxMicros: driver.maxMicros,
      });
    } catch (error) {
      if (!(error instanceof BudgetError)) throw error;
      if (error.code === "duplicate_call" || error.code === "outstanding")
        return failed("usage_unresolved");
      return failed(`budget_${error.code}`);
    }
    context.checkpoint();
    const timeout = AbortSignal.timeout(Math.min(remaining, 900_000));
    const signal = context.signal ? AbortSignal.any([timeout, context.signal]) : timeout;
    const { result, actualMicros, estimated } = await driver.invoke(prompt, signal);
    if (!result.ok && result.kind === "usage_limit") context.state.usageLimitReached = true;
    if (actualMicros !== null) {
      state.budget = settle(state.budget, callId, actualMicros, { estimated: estimated === true });
    }
    if (signal.aborted || Date.now() >= deadlineMs) return failed("cancelled_or_expired");
    if (!result.ok) {
      if (result.kind === "transient" && retry === 0 && actualMicros !== null) continue;
      return failed(`tirion_${result.kind}`);
    }
    try {
      const { proposal, artifacts } = parseRepair(input, result.text);
      Object.assign(state.artifacts, artifacts);
      return proposal;
    } catch (error) {
      if (!(error instanceof FixerError)) throw error;
      const proposal = failed("invalid_proposal");
      if (proposal.status !== "failed") throw new Error("Invalid repair failure state");
      return { ...proposal, reasonCode: error.failureCode ?? "invalid_proposal_format" };
    }
  }
  throw new Error("Unreachable retry state");
}
