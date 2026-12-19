// Interfaces for the restricted history a case is investigated in.

export type ProbeResult = "good" | "bad" | "skip";
export interface Decision {
  commit: string;
  result: ProbeResult;
}

export type BisectStep =
  | { state: "probe"; commit: string }
  | { state: "found"; culprit: string }
  /** Only skipped commits remain; `candidates` is oldest first and includes the known-bad one. */
  | { state: "ambiguous"; candidates: string[] };

/** One `git bisect` run. Git picks every commit; callers only report what they observed. */
export interface BisectSession {
  next(): Promise<BisectStep>;
  /** Commits that could still be the first bad one, oldest first. */
  candidates(): Promise<string[]>;
  mark(commit: string, result: ProbeResult): Promise<void>;
  /** Decisions made so far in order, excluding the two starting endpoints. */
  decisions(): Promise<Decision[]>;
  /** `git bisect log` output, accepted by `History.bisect` to replay the run. */
  log(): Promise<string>;
}

export interface History {
  /** Bare repository holding only commits reachable from `bad`: no remotes, tags or later refs. */
  readonly dir: string;
  readonly good: string;
  readonly bad: string;
  /** First-parent commits from `good` to `bad`, both included, oldest first. */
  readonly commits: readonly string[];
  /** Writes the commit's complete tree as a tar file, ignoring export attributes. */
  archive(commit: string, destination: string): Promise<void>;
  /**
   * Committed text of one regular file. Symlinks, submodules, folders, unsafe paths and files over
   * `maxBytes` are refused with `HistoryError("missing_commit" | "git_failed")`.
   */
  readFile(commit: string, path: string, maxBytes: number): Promise<string>;
  /** Starts a bisect, or replays a saved log. Any previous bisect state is discarded. */
  bisect(savedLog?: string): Promise<BisectSession>;
}

export type HistoryErrorCode =
  | "missing_commit"
  /** `good` is not a proper ancestor of `bad`. */
  | "not_ancestor"
  /** `good` is an ancestor, but not on the first-parent line of `bad`. */
  | "unsupported_history"
  | "shallow_source"
  | "invalid_log"
  | "git_failed";

export class HistoryError extends Error {
  readonly code: HistoryErrorCode;

  constructor(code: HistoryErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "HistoryError";
    this.code = code;
  }
}
