# Kab Toota? — When did this break?

Kab Toota is being built to identify which commit introduced a regression in a permitted repository. The investigation engine runs on real repositories in isolated containers, and `npm start -- run` connects it, the Fixer and the Verifier to the Omega workflow; that path has not yet completed on a real case. The demo below still uses synthetic workers. This is not a completed system: it does not yet produce qualifying evidence or provide a dashboard.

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

A live ChatGPT OAuth check produced separate test and implementation diffs for the synthetic addition example. The Claude route has only been mock-tested. Neither is qualifying evidence.

## Investigate a case

This runs the Investigator and Bisector on one case from [`cases/`](cases/README.md), without Omega or a model. It needs Docker on a local socket and the pinned image. Target code runs only in containers: non-root, read-only root, no network, no host files except the case's own repro, and bounded CPU, memory, processes, disk and time.

```sh
docker pull node:24.8.0-alpine
npm run build
node dist/agents/src/investigator/main.js run <caseId> --run <runId>
```

The repository is read from a full bare clone at `agents/state/mirrors/<caseId>.git`, or from `--repo <path>`. If a case has locked dependencies, run the same command with `prefetch` instead of `run` first; it is the only step with network access.

Running the command again with the same run ID resumes after an interruption, including `kill -9`. Completed probes are not repeated. The result goes to stdout and `agents/state/results/<runId>/`:

| Verdict | Meaning |
|---|---|
| `identified` | The commit failed and its parent passed, each twice, with no sign of the failure coming and going. |
| `ambiguous` | Only a set of candidates is supported: commits could not be tested, the failure is not continuous, or time ran out. |
| `flaky` | Repeating the same test gave a different result. |
| `invalid` | The endpoints, failure signature or history do not match the case. |
| `untestable` | An endpoint does not build, times out or cannot run in the sandbox. |

Only a failure with the expected signature counts as bad. Other failures, broken builds and timeouts are skips. Bisecting follows the first-parent line, so a culprit can be a merge commit.

### Run the whole pipeline on a case

`run` takes cases through the Investigator, Bisector, Fixer, Verifier and Scribe with Omega. It needs the mirrors, prefetched dependencies and Docker as above, and Tirion on the runner. The Fixer only sends a case's two files from `cases/<caseId>/repair.json` to the model when you pass `--approve-source <caseId>`; otherwise the case reports `source_not_approved` (or `no_repair_config`). The model must be one of `claude-opus-5`, `claude-opus-5-5`, `claude-sonnet-5-5` (`--profile claude-plan`) or `gpt-6-luna` (`--profile chatgpt`); there is no fallback.

```sh
npm run build
npm start -- run <runId> --case <caseId> [--case <caseId> ...] --profile claude-plan \
  --model claude-opus-5 --budget <micros> [--approve-source <caseId> ...] [--stop-after <stage>]
npm start -- resume <runId> <the same flags>
```

A `resume` with `--case` resumes a live run; without it, it resumes a demo. Resuming needs the same cases, profile, model and budget. State is private under `agents/state/live/<runId>/` and the reports go to `agents/state/live/<runId>/reports/<runId>.{json,md}`. Each model call reserves half of `--budget`. Subscription usage is never known, so that reservation stays open and blocks any further model call in the run: in practice one Fixer attempt per run. No target scanner is connected, so a repaired case is at best `unverified`.

Scoring is blind. Freeze the results first; only then can the answer key be opened:

```sh
node dist/agents/src/evaluation/main.js freeze <runId> predictions.json
node dist/agents/src/evaluation/main.js score predictions.json <answerKey>
```

## Actual work remaining

- Connect the investigation engine to the Omega workflow in place of the synthetic Investigator and Bisector.
- Connect the [verification and reporting backend](BACKEND.md) to the isolated executor and trusted target scanner, then exercise interruption and recovery on an authorized case. The web experience remains separate.
- Confirm the event gate with organizers and recheck the [product scan](https://sonarcloud.io/dashboard?id=khatri-viren_kab-toota&branch=main) on the final submission SHA. See [reviewed PR scans](BACKEND.md#product-ci-setup) for how to run Sonar from `main`. A passing product scan is not a live target scan or a qualifying overnight run.

See the [runtime handoff](RUNTIME.md) for integration gates and the [team plan](PLAN.md) for milestones. Keep synthetic output clearly distinguished from real evidence.

## Development

`contracts/index.ts` is the shared source of truth for six validated contracts: `RegressionCase`, `InvestigationResult`, `PatchProposal`, `VerificationResult`, `RunEvent`, and `MorningReport`. `npm run check` runs typechecking, linting, tests, and the build; `npm test` runs the test suite. `npm run coverage` generates LCOV and a text coverage summary. Omega uses the project-local installation; do not install or rely on a global Omega CLI.

These tests never need Docker or a network. `KAB_DOCKER=1 npx vitest run docker --no-file-parallelism` also tests isolation and recovery in real containers.

## Owners

- **Viren — Runtime & Intelligence:** Omega orchestration, CLI, durable state and recovery, and the Tirion Fixer integration.
- **Aditya — Investigation Engine:** Investigator, Bisector, Git history/replay, isolated execution, repros and evidence.
- **Prashant — Verification & Experience:** Verifier, Scribe, reporting, CI/SonarQube and the Next.js experience.

## Privacy

Do not commit credentials, private checkpoints, raw target output, or unreviewed evidence. Keep secrets in local environment/configuration only; `.env` files other than `.env.example`, `agents/state/`, run logs, and report output are ignored. Use only repositories you are authorized to inspect, and review and sanitize any artifacts before sharing them. Keep this repository private until explicitly authorized to publish.

## License

[Apache License 2.0](LICENSE)

The project is built with Tirion. [PLAN.md](PLAN.md) records milestones and submission requirements.
