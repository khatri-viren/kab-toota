import { randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fchmodSync,
  lstatSync,
  mkdirSync,
  openSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  type MorningReport,
  MorningReport as MorningReportSchema,
} from "../../../contracts/index.js";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\|/g, "\\|")
    .replace(/`/g, "\\`")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}
function code(value: string): string {
  return `\`${esc(value)}\``;
}
function sha(value: string | null): string {
  return value ? code(value) : "Unknown";
}
function check(name: string, value: string | undefined): string {
  return `${name}: ${value ?? "Not recorded"}`;
}

function historyTimeline(
  history: NonNullable<MorningReport["cases"][number]["evidence"]>["history"],
): string[] {
  if (!history) return [];
  const lines = [
    "",
    "#### Investigation timeline (observed transitions; not to scale)",
    "",
    "Each arrow joins judged revisions; it does not imply that untested revisions were judged.",
  ];
  if (history.transitions.length) {
    for (const transition of history.transitions) {
      const spacing = transition.adjacent
        ? "adjacent"
        : `uncertain; ${transition.between} revisions between`;
      lines.push(
        `- ${code(transition.from)} ── ${transition.direction} (${spacing}) ──▶ ${code(transition.to)}`,
      );
    }
  } else lines.push("- No judged transitions recorded.");
  if (history.gapCount > 0)
    lines.push(
      `- Untested gaps: ${history.gapCount} (${history.untested} revisions untested in total).`,
    );
  return lines;
}

export function renderMarkdown(report: MorningReport): string {
  const r = MorningReportSchema.parse(report);
  const lines = [
    `# Morning report — ${esc(r.runId)}`,
    "",
    ...(r.synthetic
      ? ["**SYNTHETIC DEMONSTRATION — not real investigation or submission evidence.**", ""]
      : []),
    "## Actions and totals",
    "",
    `- Cases: ${r.totals.cases}; ready for review: ${r.totals.ready}`,
    `- Run: ${code(r.runId)}; execution SHA: ${code(r.executionSha)}`,
    `- Started: ${code(r.start)}; ended: ${code(r.end)}; elapsed: ${r.elapsedMs} ms`,
    `- Cost: ${r.costMicros === null ? "Unknown (not reported)" : `${r.costMicros} microdollars`}`,
    `- Interruptions: ${r.interruptions}`,
    "- Recommended action: review each case's uncertainty and next action below; human approval is required.",
    "",
    "## Run identity and summary",
    "",
    `- Schema version: ${r.schemaVersion}`,
    `- Synthetic: ${r.synthetic ? "Yes" : "No"}`,
    "",
    "## Cases",
    "",
  ];
  if (!r.cases.length) lines.push("No cases were recorded.", "");
  for (const c of r.cases) {
    const e = c.evidence;
    lines.push(
      `### ${esc(c.caseId)}`,
      "",
      `- Verdict: ${c.verdict}`,
      `- Decision: ${c.decision}`,
      `- Interval: good ${e ? sha(e.good) : "Not recorded"} → bad ${e ? sha(e.bad) : "Not recorded"}`,
      `- Culprit: ${e ? sha(e.culprit) : "Not recorded"}`,
      `- Parent: ${e ? sha(e.parent) : "Not recorded"}`,
      `- Candidates: ${e?.candidates.length ? e.candidates.map(code).join(", ") : "None recorded"}`,
    );
    if (e) {
      lines.push(
        `- Investigation time: ${e.investigationMs === null ? "Unknown" : `${e.investigationMs} ms`}`,
        "",
        "#### Probe results",
        "",
      );
      if (e.probes.length) {
        for (const p of e.probes)
          lines.push(
            `- ${code(p.commit)} — **${p.result}**${p.skipReason ? ` (${p.skipReason})` : ""}`,
          );
        const marker = { good: "✓", bad: "✗", skip: "?" } as const;
        lines.push(
          "",
          "#### Investigation timeline (probe sequence; not to scale)",
          "",
          e.probes.map((probe) => `${marker[probe.result]} ${code(probe.commit)}`).join(" ──▶ "),
        );
      } else lines.push("No probe results recorded.");
      if (e.history) {
        const h = e.history;
        lines.push(
          "",
          "#### History coverage",
          "",
          `- Mode: deep; stopped: ${h.stopped}; limits: ${h.maxRevisions} revisions, ${h.budgetMs} ms`,
          `- Revisions: ${h.revisions}; tested ${h.tested} (good ${h.good}, bad ${h.bad}, skipped ${h.skipped}, errored ${h.errored}); untested ${h.untested}`,
          `- Exhaustive: ${h.exhaustive ? "Yes, every revision was judged" : "No. Untested revisions are not assumed good or bad"}`,
        );
        for (const t of h.transitions)
          lines.push(
            `- Transition (${t.direction}): ${code(t.from)} → ${code(t.to)}; ${t.adjacent ? "adjacent" : `uncertain, ${t.between} revisions between`}`,
          );
        for (const g of h.gaps)
          lines.push(
            `- Gap: ${g.untested} untested after ${code(g.after)}, before ${code(g.before)}`,
          );
        if (h.gapCount > h.gaps.length)
          lines.push(`- ${h.gapCount - h.gaps.length} smaller gaps not listed`);
        lines.push(...historyTimeline(h));
      }
      lines.push("", "#### Patch references", "");
      if (e.patch)
        lines.push(
          `- Attempt ${e.patch.attempt}; test ${code(e.patch.test.ref)} (SHA-256 ${code(e.patch.test.sha256)}); implementation ${code(e.patch.implementation.ref)} (SHA-256 ${code(e.patch.implementation.sha256)}).`,
        );
      else lines.push("No patch references recorded.");
      lines.push("", "#### Checks", "");
      if (e.checks)
        lines.push(
          `- ${check("Baseline", e.checks.baseline)}; ${check("Test before", e.checks.before)}; ${check("Test after", e.checks.after)}; ${check("Independent repro", e.checks.repro)}; ${check("Suite", e.checks.suite)}.`,
        );
      else lines.push("No check results recorded.");
      lines.push("", "#### Target analysis and gate", "");
      if (e.scan)
        lines.push(
          `- Target project: ${esc(e.scan.project)}; analysis ID: ${code(e.scan.analysisId)}; base: ${code(e.scan.base)}; candidate: ${code(e.scan.candidate)}; patch digest: ${code(e.scan.patchDigest)}; target gate: **${e.scan.gate}**.`,
        );
      else lines.push("No target analysis recorded.");
    } else lines.push("", "Evidence details: not recorded (minimal legacy case).", "");
    lines.push(
      "",
      "#### Evidence, risks and next action",
      "",
      `- Evidence references: ${c.evidenceRefs.length ? c.evidenceRefs.map(code).join(", ") : "None"}`,
      `- Risks: ${c.risks.length ? c.risks.map(esc).join("; ") : "None recorded"}`,
      `- Next action: ${esc(c.nextAction)}`,
      "",
    );
  }
  lines.push(
    "## Gate distinction",
    "",
    "The target analysis/gate reported per case above is distinct from the product's event gate. This report contains no product-gate result.",
    "",
  );
  return lines.join("\n");
}

function atomicFile(directory: string, name: string, contents: string): void {
  const temp = join(directory, `.${name}.${process.pid}.${randomBytes(12).toString("hex")}.tmp`);
  let fd: number | undefined;
  try {
    fd = openSync(temp, "wx", 0o600);
    fchmodSync(fd, 0o600);
    writeFileSync(fd, contents, { encoding: "utf8" });
    closeSync(fd);
    fd = undefined;
    renameSync(temp, join(directory, name));
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (existsSync(temp)) unlinkSync(temp);
  }
}

export function writeReport(directory: string, report: MorningReport): void {
  const valid = MorningReportSchema.parse(report);
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    stat = lstatSync(directory);
  }
  if (stat.isSymbolicLink() || !stat.isDirectory())
    throw new Error("report directory must be a real directory, not a symlink");
  const json = `${JSON.stringify(valid, null, 2)}\n`;
  const markdown = renderMarkdown(valid);
  atomicFile(directory, `${valid.runId}.json`, json);
  atomicFile(directory, `${valid.runId}.md`, markdown);
}
