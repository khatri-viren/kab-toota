import { z } from "zod";
import { DEEP_DEFAULTS, id } from "../../../contracts/index.js";

const positiveInt = z
  .string()
  .regex(/^[1-9]\d{0,3}$/)
  .transform(Number);
const revisionLimit = positiveInt.pipe(z.int().min(2).max(DEEP_DEFAULTS.maxRevisions));
const minuteLimit = positiveInt.pipe(z.int().max(DEEP_DEFAULTS.budgetMs / 60_000));

export interface HistorySelection {
  caseIds: string[];
  maxRevisions: number;
  budgetMs: number;
}

const flags = new Set([
  "--history-mode",
  "--history-case",
  "--history-max-revisions",
  "--history-budget-minutes",
]);

export function isHistoryFlag(flag: string): boolean {
  return flags.has(flag);
}

/** Undefined keeps fast mode; null rejects invalid or ambiguous opt-in. */
export function parseHistoryFlags(
  args: readonly (string | undefined)[],
  queued: readonly string[],
): HistorySelection | undefined | null {
  let mode: "fast" | "deep" | undefined;
  let maxRevisions: number | undefined;
  let minutes: number | undefined;
  const caseIds: string[] = [];
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (flag === "--history-mode" && mode === undefined && (value === "fast" || value === "deep")) {
      mode = value;
    } else if (flag === "--history-max-revisions" && maxRevisions === undefined) {
      const parsed = revisionLimit.safeParse(value);
      if (!parsed.success) return null;
      maxRevisions = parsed.data;
    } else if (flag === "--history-budget-minutes" && minutes === undefined) {
      const parsed = minuteLimit.safeParse(value);
      if (!parsed.success) return null;
      minutes = parsed.data;
    } else if (flag === "--history-case") {
      const parsed = id.safeParse(value);
      if (!parsed.success || !queued.includes(parsed.data) || caseIds.includes(parsed.data)) {
        return null;
      }
      caseIds.push(parsed.data);
    } else {
      return null;
    }
  }
  if (mode !== "deep") {
    return caseIds.length || maxRevisions !== undefined || minutes !== undefined ? null : undefined;
  }
  if (caseIds.length === 0) {
    if (queued.length !== 1) return null;
    caseIds.push(queued[0]);
  }
  return {
    // Code-unit order, not locale order: the ids are part of the resume fingerprint. They are unique.
    caseIds: caseIds.sort((a, b) => (a < b ? -1 : 1)),
    maxRevisions: maxRevisions ?? DEEP_DEFAULTS.maxRevisions,
    budgetMs: minutes === undefined ? DEEP_DEFAULTS.budgetMs : minutes * 60_000,
  };
}

export function historyArgs(selection: HistorySelection): string[] {
  return [
    "--history-mode",
    "deep",
    ...selection.caseIds.flatMap((caseId) => ["--history-case", caseId]),
    "--history-max-revisions",
    String(selection.maxRevisions),
    "--history-budget-minutes",
    String(selection.budgetMs / 60_000),
  ];
}
