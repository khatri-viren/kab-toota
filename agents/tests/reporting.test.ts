import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { synthetic } from "../../contracts/fixtures/synthetic.js";
import { renderMarkdown, writeReport } from "../src/reporting/index.js";

const roots: string[] = [];
function temp(): string {
  const path = mkdtempSync(join(tmpdir(), "reporting-"));
  roots.push(path);
  return path;
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("reporting", () => {
  it("renders labeled synthetic reports with evidence, costs, probes and distinct gates", () => {
    const report = synthetic("run-1").MorningReport;
    const md = renderMarkdown(report);
    expect(md).toContain("SYNTHETIC DEMONSTRATION");
    expect(md).toContain("Cases: 1; ready for review: 0");
    expect(md).toContain("Cost: 0 microdollars");
    expect(md).toContain("Probe results");
    expect(md).toContain("Target analysis and gate");
    expect(md).toContain("distinct from the product's event gate");
    expect(md).toContain("test `synthetic-test`");
  });
  it("renders a compact deep-history timeline without implying coverage of gaps", () => {
    const report = synthetic("run-timeline").MorningReport;
    const base = report.cases[0];
    if (!base.evidence) throw new Error("Expected case evidence");
    const from = "1".repeat(40);
    const to = "3".repeat(40);
    const md = renderMarkdown({
      ...report,
      synthetic: false,
      cases: [
        {
          ...base,
          evidence: {
            ...base.evidence,
            history: {
              mode: "deep",
              maxRevisions: 10,
              budgetMs: 1000,
              stopped: "time_budget",
              revisions: 10,
              tested: 4,
              good: 2,
              bad: 1,
              skipped: 1,
              errored: 0,
              untested: 6,
              exhaustive: false,
              transitions: [{ from, to, direction: "break", between: 2, adjacent: false }],
              gaps: [{ after: from, before: to, untested: 2 }],
              gapCount: 2,
            },
          },
        },
      ],
    });
    expect(md).toContain("Investigation timeline (probe sequence; not to scale)");
    expect(md).toContain(
      "✓ `1111111111111111111111111111111111111111` ──▶ ✗ `3333333333333333333333333333333333333333`",
    );
    expect(md).toContain("Investigation timeline (observed transitions; not to scale)");
    expect(md).toContain(`\`${from}\` ── break (uncertain; 2 revisions between) ──▶ \`${to}\``);
    expect(md).toContain("Untested gaps: 2 (6 revisions untested in total).");
    expect(md).toContain("does not imply that untested revisions were judged");
  });
  it("escapes untrusted markup and renders unknown cost and minimal legacy cases", () => {
    const report = {
      ...synthetic("run-escape").MorningReport,
      costMicros: null,
      cases: [
        {
          ...synthetic("run-escape").MorningReport.cases[0],
          caseId: "case-1",
          nextAction: "<script>[click](evil) & `x`</script>",
          evidence: undefined,
        },
      ],
    };
    const md = renderMarkdown(report);
    expect(md).toContain("Unknown (not reported)");
    expect(md).toContain("&lt;script&gt;");
    expect(md).not.toContain("[click](evil)");
    expect(md).toContain("minimal legacy case");
  });
  it("writes deterministic private JSON and Markdown, replacing prior output", () => {
    const root = temp();
    const dir = join(root, "reports");
    const report = synthetic("run-write").MorningReport;
    writeReport(dir, report);
    const first = readFileSync(join(dir, "run-write.json"), "utf8");
    writeReport(dir, report);
    expect(readFileSync(join(dir, "run-write.json"), "utf8")).toBe(first);
    expect(readFileSync(join(dir, "run-write.md"), "utf8")).toBe(renderMarkdown(report));
    expect(statSync(join(dir, "run-write.json")).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(["run-write.json", "run-write.md"]);
  });
  it("repairs a partially published pair on rerun and rejects symlink directories", () => {
    const root = temp();
    const dir = join(root, "reports");
    mkdirSync(dir);
    const report = synthetic("run-partial").MorningReport;
    mkdirSync(join(dir, "run-partial.md"));
    expect(() => writeReport(dir, report)).toThrow();
    rmSync(join(dir, "run-partial.md"), { recursive: true });
    writeReport(dir, report);
    expect(readFileSync(join(dir, "run-partial.json"), "utf8")).toContain('"runId": "run-partial"');
    expect(readFileSync(join(dir, "run-partial.md"), "utf8")).toContain("Morning report");
    const link = join(root, "link");
    symlinkSync(dir, link);
    expect(() => writeReport(link, report)).toThrow(/symlink/);
  });
  it("validates before touching outputs", () => {
    const dir = join(temp(), "reports");
    const report = { ...synthetic("bad").MorningReport, runId: "../escape" };
    expect(() => writeReport(dir, report as never)).toThrow();
    expect(existsSync(dir)).toBe(false);
  });
});
