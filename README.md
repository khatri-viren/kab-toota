# Kab Toota? — When did this break?

Kab Toota is being built to identify which commit introduced a regression in a permitted repository. The current code is a synthetic runtime foundation, not a completed investigation system. It does not yet analyze a real target repository, execute target tests, produce qualifying evidence, or provide a dashboard.

## Synthetic offline demo

The demo orchestrates fixture workers through the project-local Omega package. Its worker results, events and reports are synthetic; the Fixer fixture exercises parsing and budget bookkeeping without starting a subprocess. Nothing in this demo inspects or executes a target repository. Run IDs identify checkpoints: use a fresh ID for each run. The checkpoint fingerprint is version 2 and covers the execution SHA, queued cases, target duration and driver limits, so old demo checkpoints may not resume under this version.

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

## Opt-in live sample

Choose **one** profile. Check `tirion auth status chatgpt` or `tirion auth status claude-plan` on the runner and confirm the account's usage limits first. Use a new run ID and a positive reservation in microdollars.

```text
npm start -- preflight <run-id> --chatgpt <reservationMicros>
npm start -- preflight <run-id> --claude-plan <reservationMicros>
```

`--chatgpt` pins GPT-6 Luna; `--claude-plan` pins Claude Sonnet 5.5. The preflight uses account quota for one synthetic prompt, denies tools and never falls back to another model. The reservation is local bookkeeping, **not** a provider billing cap. A successful proposal is still `unverified`, with `costMicros: null` until billing can be reconciled. The two diffs stay in the private journal under `agents/state/preflight/<run-id>/`. No target code is executed.

A live ChatGPT OAuth check produced separate test and implementation diffs for the synthetic addition example. The Claude route has only been mock-tested. Neither is qualifying evidence.

## Actual work remaining

- Connect real investigation stages to authorized, isolated target execution and evidence capture.
- Implement real verification, reporting and the web experience; exercise interruption and recovery on an authorized case.
- Establish trustworthy results on a real case. SonarQube analysis has not been run and is not currently integrated; there is no qualifying run.

See the [runtime handoff](RUNTIME.md) for integration gates and the [team plan](PLAN.md) for milestones. Keep synthetic output clearly distinguished from real evidence.

## Development

`contracts/index.ts` is the shared source of truth for six validated contracts: `RegressionCase`, `InvestigationResult`, `PatchProposal`, `VerificationResult`, `RunEvent`, and `MorningReport`. `npm run check` runs typechecking, linting, tests, and the build; `npm test` runs the test suite. `npm run coverage` generates LCOV and a text coverage summary. Omega uses the project-local installation; do not install or rely on a global Omega CLI.

## Owners

- **Viren — Runtime & Intelligence:** Omega orchestration, CLI, durable state and recovery, and the Tirion Fixer integration.
- **Aditya — Investigation Engine:** Investigator, Bisector, Git history/replay, isolated execution, repros and evidence.
- **Prashant — Verification & Experience:** Verifier, Scribe, reporting, CI/SonarQube and the Next.js experience.

## Privacy

Do not commit credentials, private checkpoints, raw target output, or unreviewed evidence. Keep secrets in local environment/configuration only; `.env` files other than `.env.example`, `agents/state/`, run logs, and report output are ignored. Use only repositories you are authorized to inspect, and review and sanitize any artifacts before sharing them. Keep this repository private until explicitly authorized to publish.

## License

[Apache License 2.0](LICENSE)

The project is built with Tirion. [PLAN.md](PLAN.md) records milestones and submission requirements.
