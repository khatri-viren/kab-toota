# Kab Toota? — When did this break?

Kab Toota is being built to identify which commit introduced a regression in a permitted repository. It will compare known-good and known-bad revisions, show its evidence and uncertainty, and leave patch and review decisions to people. The investigation engine runs on real repositories in isolated containers. The Fixer, Verifier, reports and dashboard are not connected to it yet, so this is not a completed system.

## Current offline foundation

The deterministic synthetic demo runs its stages through the project-local Omega package and makes no model calls. Its results are synthetic examples only: they are not real investigation results, qualifying evidence, or proof of the planned workflow. Local demo state is written below `agents/state/demo/` and is ignored by Git.

Prerequisites: Node.js 22.18 or later and npm 11.6.0 (see `package.json`). From this directory, install and check the project:

```sh
npm ci
npm run check
npm run coverage
npm run omega -- --version
```

The Omega command uses the project-local installation; do not install or rely on a global Omega CLI. Build before running the CLI:

```sh
npm run build
npm start -- demo example
npm start -- resume example
```

To demonstrate stopping and resuming at a stage boundary:

```sh
npm start -- demo pause1 --stop-after bisector
npm start -- resume pause1
```

The Tirion read-only subprocess adapter is tested with fake processes. It is not connected to the offline demo and has not been tested against a live Tirion process. There is not yet a web dashboard or SonarQube analysis.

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

Scoring is blind. Freeze the results first; only then can the answer key be opened:

```sh
node dist/agents/src/evaluation/main.js freeze <runId> predictions.json
node dist/agents/src/evaluation/main.js score predictions.json <answerKey>
```

## Owners and next steps

- **Viren — Runtime & Intelligence:** Omega orchestration, CLI, durable state and recovery, and the Tirion Fixer integration.
- **Aditya — Investigation Engine:** Investigator, Bisector, Git history/replay, isolated execution, repros and evidence.
- **Prashant — Verification & Experience:** Verifier, Scribe, reporting, CI/SonarQube and the Next.js experience.

Next, connect the investigation engine to the live Omega workflow, then implement verification/reporting and the web experience. Validate the complete flow on an authorized real case, test interruption/recovery, and only then establish real SonarQube results and any qualifying run. Keep synthetic output clearly distinguished from real evidence throughout.

## Contracts and tests

`contracts/index.ts` is the shared source of truth for six validated contracts: `RegressionCase`, `InvestigationResult`, `PatchProposal`, `VerificationResult`, `RunEvent`, and `MorningReport`. Run `npm test` for the test suite; `npm run check` also runs typechecking, linting, tests, and the build. `npm run coverage` generates LCOV and a text coverage summary.

These tests never need Docker or a network. `KAB_DOCKER=1 npx vitest run docker --no-file-parallelism` also tests isolation and recovery in real containers.

## Privacy

Do not commit credentials, private checkpoints, raw target output, or unreviewed evidence. Keep secrets in local environment/configuration only; `.env` files other than `.env.example`, `agents/state/`, run logs, and report output are ignored. Use only repositories you are authorized to inspect, and review and sanitize any artifacts before sharing them.

## License

[Apache License 2.0](LICENSE)

The project is built with Tirion. Omega runs the deterministic offline workflow; no live Tirion invocation or model is part of that demo. See the [team plan](PLAN.md) for milestones and submission requirements.
