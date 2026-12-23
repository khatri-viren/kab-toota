# Kab Toota? — When did this break?

Kab Toota investigates when a regression appeared in a permitted repository. It runs reviewed reproductions in isolated containers and records evidence in an Omega journal. Repair, verification, and target analysis are explicit opt-ins; diagnosis does not need a model account. A local report or passing audit does not by itself establish a qualifying run.

## What the agents do

Give Kab Toota a good commit, a bad commit and a command that shows the bug. Five agents run in order on [Omega](https://github.com/future-agi/omega):

| Agent | Job |
|---|---|
| **Investigator** | Runs the repro twice at each end. The good commit must pass and the bad commit must fail for the expected reason, or the case stops here. |
| **Bisector** | Searches the history between them for the commit that broke it, and confirms that commit and its parent twice. It can then test more of the history to look for other changes. |
| **Fixer** | Asks Tirion for a fix and a regression test, for approved cases only. |
| **Verifier** | Checks that the new test fails before the fix and passes after it, then runs the repro and the existing tests. With SonarQube set up, it also checks the target's quality gate. |
| **Scribe** | Writes the morning report for every case, including failures and anything uncertain. |

Code under investigation runs only in Docker containers with no network. Progress is saved as it goes, so a stopped run can continue from the last saved step. A person approves every fix; nothing is merged automatically.

**To run them:** try the [offline demo](#synthetic-offline-demo) first, then see [live diagnosis](#live-diagnosis-cli-and-audit) and [verified repair](#verified-repair-opt-in-live).

**Evidence**

- [Six-hour unattended run](runs/qualifying-20261223-02/README.md): 7 h 5 min, 14 cases, no interruptions
- [Verified repair](runs/overnight-mustache-repair-04/overnight-mustache-repair-04.md): a Mustache fix that passed its tests and its own SonarQube scan
- [Stop and resume](runs/overnight-live-recovery-01/overnight-live-recovery-01.md): a separate, short recovery run
- [SonarQube Cloud project](https://sonarcloud.io/project/overview?id=khatri-viren_kab-toota)

## Synthetic offline demo

The demo orchestrates fixture workers through the project-local Omega package. Its worker results, events and reports are synthetic; the Fixer fixture exercises parsing and budget bookkeeping without starting a subprocess. Nothing in this demo inspects or executes a target repository. Run IDs identify checkpoints: use a fresh ID for each run. Checkpoint fingerprint v3 covers the execution SHA, queued cases, target duration, driver limits and verification mode. Start a fresh run rather than resuming a v2 checkpoint.

Prerequisites: Node.js 22.18 or later and npm 11.6.0 (see `package.json`). From this directory:

```sh
npm ci
npm run check
npm run coverage
npm run omega -- --version
```

`npm run check` builds the CLI. To run a single offline case, use `npm start -- demo example`. To pause and resume the queued example at the bisector stage, pass `--queue` on both commands:

```sh
npm start -- demo offline-queue-v2 --queue --stop-after bisector
npm start -- resume offline-queue-v2 --queue
```

State and event exports are written under `agents/state/demo/<run-id>/`; `/agents/state/` is Git-ignored private local runtime state. Treat it as synthetic, local data, not evidence to share or commit. Use a new run ID instead of reusing IDs from earlier demos.

After completion, read `agents/state/demo/<run-id>/reports/<run-id>.md` or its `.json` counterpart. The Verifier checks actual Fixer diff structure and hashes but the executor supplies **simulated** test outcomes. No synthetic case can reach `ready_for_review`. The Scribe includes skipped and failed cases. Resuming a completed run regenerates the reports from the journal without another model call.

## Opt-in live sample

Choose **one** profile. Check `tirion auth status chatgpt` or `tirion auth status claude-plan` on the runner and confirm the account's usage limits first. Use a new run ID and a positive reservation in microdollars.

```text
npm start -- preflight <run-id> --chatgpt <reservationMicros>
npm start -- preflight <run-id> --claude-plan <reservationMicros>
```

`--chatgpt` pins GPT-6 Luna; `--claude-plan` pins Claude Sonnet 5.5. The preflight uses account quota for one synthetic prompt, denies tools and never falls back to another model. The reservation is local bookkeeping, **not** a provider billing cap. A successful proposal is still `unverified`, with `costMicros: null` until billing can be reconciled. The two diffs stay in the private journal under `agents/state/preflight/<run-id>/`. No target code is executed.

A later live `claude-plan` run (`overnight-mustache-repair-04`) completed all five stages on the first proposal: the baseline passed, the regression test failed before the fix and passed after it, and the independent reproduction, suite and matching target Sonar gate passed. Its report marked the patch `ready_for_review`; human review remained open. The one model call was estimated at $0.25 with usage unresolved, so actual charge is unknown. This is evidence for that Mustache repair only, not proof of a six-hour run or qualifying submission evidence. The separate ChatGPT OAuth check remains a synthetic preflight, not repair evidence.

## Live diagnosis CLI and audit

### Clean clone setup

Clone this repository and install the locked workspace dependencies. These commands build and test the project; they do not start a live target run:

```sh
git clone https://github.com/khatri-viren/kab-toota.git
cd kab-toota
npm ci
npm run check
```

`npm start` invokes the built CLI (`dist/agents/src/cli/index.js`), so build before the first run, for example with `npm run build`. Live diagnosis runs only the Investigator and Bisector for reviewed manifests in [`cases/`](cases/README.md); it does not invoke a model, Fixer, verifier, scanner or upload by default. It needs Docker on a local socket, the manifest's pinned image, and a full bare mirror at `agents/state/mirrors/<caseId>.git`. Prepare the permitted case and mirror separately; the CLI does not clone repositories or prefetch dependencies. Target code runs in the configured isolated containers.

For example, the case ID below is in the manifest `cases/mustache-indented-partial-lambda.json`. From the repository root:

```sh
npm start -- live mustache-diagnosis-01 mustache-indented-partial-lambda
```

Use a fresh, unique run ID. Optionally use `--stop-after investigator`, `--stop-after bisector`, or `--stop-after scribe` to pause at a stage. To stop an active run, send SIGINT (Ctrl-C) or SIGTERM and wait for the process to exit and clean up. Resume an interrupted or intentionally paused run using the same run ID and exactly the same ordered case list, reserve list and target window, adding `--resume`; do not start a second writer for the same run. For a queue with a reserve case, set a positive selection window (minutes):

```sh
npm start -- live mustache-queue-01 mustache-indented-partial-lambda --reserve underscore-shuffle-string --target-minutes 120
npm start -- live mustache-queue-01 mustache-indented-partial-lambda --reserve underscore-shuffle-string --target-minutes 120 --resume
```

The `.md` report is the human-readable view and the `.json` file is the structured report. Live reports are written to `agents/state/live/<run-id>/reports/<run-id>.md` and `.json`; a clean clone will not contain these private, run-specific artifacts until a run completes. Open the Markdown file locally, for example `less agents/state/live/<run-id>/reports/<run-id>.md`, and use `npm start -- audit <run-id>` for the separate read-only structural audit. Review and sanitize any output before sharing it.

`--target-minutes` is the window for selecting queued cases, not a hard total-run deadline; a selected reserve case is allowed to finish after the window. Each active case has a 90-minute deadline, and an expired investigation may be unresolved. SIGINT/SIGTERM requests cancellation and cleanup. Wait for the process to exit before resuming. If state is corrupt, inputs/fingerprint changed, or another process holds the journal lock, stop and inspect private state rather than deleting it or starting over with that ID. A new ID starts a new run, not a continuation.

### Deep history (opt-in)

Fast bisection is the default. Deep history follows ordinary bisection with additional distinct probes on both sides of the suspected boundary, so the report can show where a regression disappeared or returned. It uses at most 120 distinct revisions and up to 65 minutes for historical investigation by default. Neither limit is a duration target, and the overall 90-minute case deadline still applies. The report distinguishes observed transitions from gaps; it does not describe partial coverage as exhaustive.

```sh
npm start -- live threejs-deep-pilot-01 threejs-extrude-missing-caps \
  --history-mode deep --history-max-revisions 120 --history-budget-minutes 65
```

In a mixed queue, repeat `--history-case <caseId>` for the reviewed cases that should receive deep validation. All other cases remain in fast mode. Reuse the same history settings when resuming. A failed, interrupted, or timed-out sample is not evidence of enough productive work for launch. Project the serial workload from the fastest successful sample per case in its intended mode, excluding optional repair stages that may not run.

### Verified repair (opt-in, live)

`--repair` adds the Fixer and Verifier to the same command. It makes real Tirion calls with the named model (one fresh, empty, read-only ask workspace per call). `--sonar-case` selects the single authorized case whose baseline and candidate may be uploaded. Other approved repairs can pass tests but remain `unverified`:

```sh
npm start -- live mustache-repair-01 mustache-indented-partial-lambda --repair --profile claude-plan --model claude-opus-5 --budget 2000000 --approve-source mustache-indented-partial-lambda --sonar-case mustache-indented-partial-lambda --sonar-project khatri-viren_kab-toota-mustache --sonar-organization khatri-viren
```

- `--model` must be allowlisted for `--profile` (`claude-plan`: `claude-opus-5`, `claude-opus-5-5`, `claude-sonnet-5-5`; `chatgpt`: `gpt-6-luna`). Calls time out after 900 seconds.
- `--budget <micros>` sets the local run, case and Tirion limits, not a provider billing cap. For `claude-plan`, unknown usage settles at the configured default `unknownCallMicros` of 250000 ($0.25) per call; `--estimate <micros>` overrides it. The estimate is charged to every hard budget limit, recorded as estimated, and surfaced as `usage_unresolved` in the case/report and Fixer event. For example, `--budget 2000000` allows up to eight such calls, including retries. Each call reserves the estimate (or half the budget when no estimate is configured). Other profiles remain unresolved unless an estimate is explicitly supplied. An interrupted call with no recorded outcome still blocks later calls. Estimated amounts are not reported as confirmed spend. A provider usage/rate-limit response ends further repair dispatch for that run; queued cases continue to the report as marked.
- Only cases named by `--approve-source` with a reviewed `cases/<caseId>/repair.json` (`source`, `test`, `testCommand`, `failureSignature`) are repaired. The config names two distinct, existing regular `.js` or `.ts` files at the known-bad commit. Use plain repository-relative paths, such as `lib/loader.js` and `test/loader-test.js`; traversal, hidden directories and `node_modules` are refused. Other queued cases are still investigated and reach the Scribe without a model call.
- The Sonar flags need `SONAR_TOKEN` in the environment or the git-ignored root `.env`. The product project is refused. The project's New Code must be "Previous version": a baseline of `bad` is analysed once before the first candidate. Without the Sonar flags every case ends `unverified` at best.
- Scans run in `sonarsource/sonar-scanner-cli`, pinned by digest, which must already be pulled. Intents and receipts are kept under `agents/state/sonar/scans/`. An intent without a receipt is never uploaded again; inspect it by hand.
- Resume with exactly the same flags plus `--resume`; other repair or scan settings fail the fingerprint check.

The private journal and event export are under `agents/state/live/<runId>/` (`journal.json`, `events.jsonl`); reports are `agents/state/live/<runId>/reports/<runId>.json` and `.md`. Keep these local and review/sanitize before sharing. After a report exists, the read-only audit command is:

```sh
npm start -- audit mustache-diagnosis-01
```

Audit reads `events.jsonl` and the JSON report from those locations. Its structural criteria include at least six uninterrupted hours, no event gap over 30 minutes, and required stage evidence. Its `eligibleForHumanReview` result means only that the exports are internally consistent against those criteria; it does not verify the actual diagnosis, artifacts, costs, permissions or claims. In particular, this diagnosis-only flow lacks fixer and verifier stages, so it cannot pass the audit's full repair-stage requirement. Audit output is not certification, and no completed certification is claimed.

The standalone `node dist/agents/src/investigator/main.js run <caseId> --run <runId>` remains available for one-case investigation without Omega. See [`cases/README.md`](cases/README.md) for manifest and mirror preparation, and `agents/state/results/<runId>/` for its result. Only the expected failure signature counts as bad; unrelated failures, broken builds and timeouts are skips. Bisecting follows the first-parent line, so a culprit can be a merge commit.

Scoring is blind. Freeze the results first; only then can the answer key be opened:

```sh
node dist/agents/src/evaluation/main.js freeze <runId> predictions.json
node dist/agents/src/evaluation/main.js score predictions.json <answerKey>
```

## Actual work remaining

- Put the newer three.js cases through the full private qualification; they are only screened so far.
- Get a target SonarQube scan and a verified repair for more cases than Mustache.
- Keep recovery runs under their own run ID. A recovery run must not count as uninterrupted evidence. See the [verification and reporting backend](docs/BACKEND.md).
- Confirm the event gate with organizers and recheck the [product scan](https://sonarcloud.io/dashboard?id=khatri-viren_kab-toota&branch=main) on the final submission SHA. See [reviewed PR scans](docs/BACKEND.md#product-ci-setup) for how to run Sonar from `main`. A passing product scan is not a live target scan or a qualifying overnight run.

See the [runtime handoff](docs/RUNTIME.md) for integration gates and the [team plan](docs/PLAN.md) for milestones. Keep synthetic output clearly distinguished from real evidence.

## Development

`contracts/index.ts` is the shared source of truth for six validated contracts: `RegressionCase`, `InvestigationResult`, `PatchProposal`, `VerificationResult`, `RunEvent`, and `MorningReport`. `npm run check` runs typechecking, linting, tests, and the build; `npm test` runs the test suite. `npm run coverage` generates LCOV and a text coverage summary. Omega uses the project-local installation; do not install or rely on a global Omega CLI.

These tests never need Docker or a network. `KAB_DOCKER=1 npx vitest run docker --no-file-parallelism` also tests isolation and recovery in real containers.

## Owners

- **Viren — Runtime & Intelligence:** Omega orchestration, CLI, durable state and recovery, and the Tirion Fixer integration.
- **Aditya — Investigation Engine:** Investigator, Bisector, Git history/replay, isolated execution, repros and evidence.
- **Prashant — Verification & Experience:** Verifier, Scribe, reporting, CI/SonarQube and the Next.js experience.

## Privacy

Do not commit credentials, private checkpoints, raw target output, or unreviewed evidence. Keep secrets in local environment/configuration only; `.env` files other than `.env.example`, `agents/state/`, run logs, and report output are ignored. Use only repositories you are authorized to inspect, and review and sanitize any artifacts before sharing them. At the 21 December 2026 readiness assessment, the GitHub repository was public under the Apache 2.0 license. Visibility may change; verify the current repository page rather than treating this snapshot as a live status check. Public source does not make local state public: keep credentials, private checkpoints, raw target output and unreviewed evidence out of commits and review/sanitize artifacts before sharing.

## License

[Apache License 2.0](LICENSE)

The project is built with Tirion. [PLAN.md](docs/PLAN.md) records milestones and submission requirements.
