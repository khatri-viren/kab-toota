import { CommitField } from "./components/CommitField";
import { CopyCommand } from "./components/CopyCommand";
import { Dawn } from "./components/Dawn";
import { Faq, type Qa } from "./components/Faq";
import { GlassMark } from "./components/GlassMark";
import { HeroLens } from "./components/HeroLens";
import { Manifesto } from "./components/Manifesto";
import { NightShift, type Step } from "./components/NightShift";
import { Observer } from "./components/Observer";
import { Reveal } from "./components/Reveal";
import { Stats } from "./components/Stats";
import { type Verdict, VerdictStage } from "./components/VerdictStage";

const STEPS: Step[] = [
  {
    tag: "check",
    name: "Investigator",
    body: "Runs the repro at both ends. Good has to pass twice and bad has to fail twice, for the expected reason, or the case stops here.",
    meta: "Docker sandbox · two runs per endpoint · failure signature",
  },
  {
    tag: "search",
    name: "Bisector",
    body: "Lets git bisect choose the next commit, builds and tests it, and saves the result. A commit that won't build is skipped, not blamed.",
    meta: "git bisect · first-parent history · resumable probes",
  },
  {
    tag: "repair",
    name: "Fixer",
    body: "Gives Tirion the suspect commit, the repro and the evidence, and asks for a fix with a regression test.",
    meta: "Tirion · evidence in, patch and test out",
  },
  {
    tag: "prove",
    name: "Verifier",
    body: "The new test must fail before the patch and pass after it. Then the existing suite and SonarQube run.",
    meta: "before and after · full suite · quality gate",
  },
  {
    tag: "report",
    name: "Scribe",
    body: "Writes the morning report: the commit or the remaining candidates, the fix, what is uncertain and what needs a decision.",
    meta: "JSON and Markdown · every case, failures included",
  },
];

const VERDICTS: Verdict[] = [
  {
    id: "identified",
    title: "Identified",
    body: "The commit failed and its parent passed, each twice, with no sign of the failure coming and going.",
    signals: ["Commit fails twice", "Parent passes twice", "No flip-flopping between them"],
  },
  {
    id: "ambiguous",
    title: "Ambiguous",
    body: "Only a set of candidates is supported. The report names the set and why it couldn't narrow further.",
    signals: ["Untestable commits in the range", "Failure isn't continuous", "Time ran out"],
  },
  {
    id: "flaky",
    title: "Flaky",
    body: "Repeating the same test on the same commit gave a different result, so no commit is blamed.",
    signals: ["Same commit, same test", "Different results", "Reported, never guessed"],
  },
  {
    id: "invalid",
    title: "Invalid",
    body: "The case itself doesn't hold up, so the search never starts.",
    signals: ["Endpoints don't behave as described", "Wrong failure signature", "History doesn't fit"],
  },
  {
    id: "untestable",
    title: "Untestable",
    body: "An endpoint can't be run in the sandbox, so there is nothing trustworthy to compare.",
    signals: ["Endpoint won't build", "Timed out", "Can't run in the sandbox"],
  },
];

const FAQ: Qa[] = [
  {
    q: "Does it run the code on my machine?",
    a: "Only inside a container: non-root, read-only root filesystem, no network, and only the case's own repro mounted. Nothing from the repository under investigation runs on the host.",
  },
  {
    q: "What if it can't find the commit?",
    a: "It says so. You get an ambiguous, flaky, invalid or untestable verdict with the reason, never a guess dressed up as an answer.",
  },
  {
    q: "Will it merge the fix?",
    a: "No. A person approves every change. The fix arrives as a proposed patch with a test that fails before it and passes after it.",
  },
  {
    q: "What happens if it crashes overnight?",
    a: "Run the same command with the same run ID. It resumes from the last saved step and doesn't repeat finished probes.",
  },
  {
    q: "Which projects does it support?",
    a: "One JavaScript and TypeScript environment for now, on Node 24, given a known-good commit, a known-bad commit and a command that reproduces the bug.",
  },
  {
    q: "Is it finished?",
    a: "Not yet. The investigation engine runs on real repositories. Connecting it to the full overnight pipeline is the remaining work.",
  },
];

const SANDBOX = [
  ["User", "Non-root"],
  ["Root filesystem", "Read-only"],
  ["Network", "None"],
  ["Host files", "The case's own repro, nothing else"],
  ["Limits", "CPU, memory, processes, disk and time"],
  ["Interrupted", "Run the same command again; finished probes are not repeated"],
];

const CASES = [
  ["load() drops blank lines at the start of a literal block scalar", "js-yaml-load-leading-blank-lines", "nodeca/js-yaml", "25", "13", "19.1 s"],
  ["A function section in an indented partial receives the wrong text", "mustache-indented-partial-lambda", "janl/mustache.js", "19", "12", "15.5 s"],
  ["_.shuffle() returns a string unchanged", "underscore-shuffle-string", "jashkenas/underscore", "203", "16", "19.4 s"],
];

const REPORT = [
  ["What broke", "The first failing commit, or the smallest set of candidates the evidence supports, with the probe results behind it."],
  ["What was fixed", "The patch and its regression test: failing before, passing after, with suite and quality gate results."],
  ["What is uncertain", "Skipped commits, flaky runs, interruptions and every case that never reached the Fixer."],
  ["What needs you", "The next decision for a person, with the time and cost spent so far."],
];

export default function Home() {
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <header className="nav">
        <a className="wordmark" href="#top">
          <span className="wordmark-dot" aria-hidden="true" />
          kab toota
        </a>
        <nav aria-label="Sections" className="nav-links">
          <a href="#how">How it works</a>
          <a href="#verdicts">Verdicts</a>
          <a href="#sandbox">Sandbox</a>
          <a href="#cases">Cases</a>
        </nav>
        <a className="pill pill-solid nav-cta" href="#run">
          Run it locally
        </a>
      </header>

      <main id="main">
        {/* ---------------- Night ---------------- */}
        <div className="hero-pin">
        <section className="hero" id="top" aria-labelledby="hero-title">
          <CommitField />
          <HeroLens
            caption="check / search / repair / prove"
          />
          <div className="hero-copy">
            <p className="label">WeMakeDevs Night Shift 2026 · regression search</p>
            <h1 className="h1" id="hero-title">
              when did
              <br />
              this break?
            </h1>
            <div className="hero-foot">
              <p className="hero-lede">
                Give it a good commit, a bad commit and a command that shows the bug. Overnight it
                finds the commit that did it, checks a fix and leaves you a report.
              </p>
              <div className="hero-actions">
                <a className="pill pill-solid" href="#how">
                  See how it works <span aria-hidden="true">→</span>
                </a>
                <a className="pill pill-quiet" href="#cases">
                  See the cases
                </a>
              </div>
            </div>
          </div>
        </section>

        <section className="section manifesto lens-stage" aria-labelledby="manifesto-label">
          <div className="wrap">
            <p className="label" id="manifesto-label">
              The problem
            </p>
            <Manifesto
              text="A test went red overnight. Somewhere between the last good release and this morning is the one commit that did it. Finding it by hand costs a morning. Guessing costs more. Kab Toota walks the history for you and shows its working."
              dimFrom={30}
              driven
            />
          </div>
        </section>
        </div>



        <Observer />

        <section id="how" aria-labelledby="shift-title">
          <NightShift steps={STEPS} />
        </section>

        <section id="verdicts" aria-label="Verdicts">
          <VerdictStage items={VERDICTS} />
        </section>

        <section className="section" id="sandbox" aria-labelledby="sandbox-title">
          <div className="wrap split">
            <div>
              <p className="label">Sandbox</p>
              <h2 className="h2" id="sandbox-title">
                Target code never
                <br />
                leaves the box.
              </h2>
              <p className="section-lede">
                Code from the repository under investigation only runs inside a container, and every
                probe starts clean. Pull the plug mid-run and the same command picks up where it
                stopped.
              </p>
            </div>
            <dl className="spec" data-reveal>
              {SANDBOX.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ---------------- Morning ---------------- */}
        <Dawn />

        <section className="section paper" id="cases" aria-labelledby="cases-title">
          <div className="wrap">
            <div className="section-head">
              <p className="label">Measured, not promised</p>
              <h2 className="h2" id="cases-title">
                Three real bugs.
              </h2>
              <p className="section-lede">
                Each is a publicly documented bug in an open source JavaScript project. The answer
                key stays outside the repository, and results are frozen before scoring.
              </p>
            </div>

            <Stats
              items={[
                { value: 3, label: "Real bugs" },
                { value: 247, label: "Commits searched" },
                { value: 41, label: "Sandboxed runs" },
                { value: 54, decimals: 1, suffix: "s", label: "Investigation, all three" },
              ]}
            />

            {/* The repository links let keyboard users focus into this area and scroll it. */}
            <div className="table-scroll" role="region" aria-labelledby="cases-title">
              <table className="cases">
                <thead>
                  <tr>
                    <th scope="col">Bug</th>
                    <th scope="col">Repository</th>
                    <th scope="col" className="num">
                      Commits
                    </th>
                    <th scope="col" className="num">
                      Runs
                    </th>
                    <th scope="col" className="num">
                      Time
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {CASES.map(([symptom, id, repo, commits, runs, time]) => (
                    <tr key={id}>
                      <th scope="row">
                        {symptom}
                        <span className="case-id">{id}</span>
                      </th>
                      <td className="mono">
                        <a href={`https://github.com/${repo}`}>{repo}</a>
                      </td>
                      <td className="num">{commits}</td>
                      <td className="num">{runs}</td>
                      <td className="num">{time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="footnote">
              Measured on Dec 19, 2026 with Docker Desktop on an 8 GB Mac. Times cover investigation
              only, not repair, test suites or analysis.
            </p>
          </div>
        </section>

        <section className="section paper" id="report" aria-labelledby="report-title">
          <div className="wrap">
            <div className="section-head">
              <p className="label">The morning report</p>
              <h2 className="h2" id="report-title">
                Totals and actions first.
                <br />
                Every case, even the failures.
              </h2>
            </div>
            <ol className="columns" data-reveal>
              {REPORT.map(([k, v], n) => (
                <li key={k}>
                  <span className="label">0{n + 1}</span>
                  <h3>{k}</h3>
                  <p>{v}</p>
                </li>
              ))}
            </ol>
            <p className="closing">
              A person approves every change. <span>Nothing is merged automatically.</span>
            </p>
          </div>
        </section>

        <section className="section paper faq-section" id="faq" aria-labelledby="faq-title">
          <div className="wrap faq-wrap">
            <div>
              <p className="label">Questions</p>
              <h2 className="h2 h2-xl" id="faq-title">
                Good
                <br />
                questions
              </h2>
            </div>
            <Faq items={FAQ} />
          </div>
        </section>

        <section className="section run" id="run" aria-labelledby="run-title">
          <div className="wrap split">
            <div>
              <p className="label">Run it</p>
              <h2 className="h2" id="run-title">
                Start one tonight.
              </h2>
              <p className="section-lede">
                Needs Docker on a local socket and the pinned image. Use a fresh run ID; running the
                same command again resumes an interrupted run.
              </p>
            </div>
            <CopyCommand
              lines={[
                "docker pull node:24.8.0-alpine",
                "npm run build",
                "node dist/agents/src/investigator/main.js run <caseId> --run <runId>",
              ]}
            />
          </div>
        </section>
      </main>

      <GlassMark />

      <footer className="footer">
        <span>© 2026 Kab Toota · Viren, Aditya, Prashant</span>
        <span>Built with Omega and Tirion · Apache 2.0</span>
      </footer>

      <Reveal />
    </>
  );
}
