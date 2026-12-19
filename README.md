# Kab Toota? — When did this break?

Kab Toota is being built to identify which commit introduced a regression in a permitted repository. It will compare known-good and known-bad revisions, show its evidence and uncertainty, and leave patch and review decisions to people. The current implementation is an offline foundation, not a completed investigation system.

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

The Tirion read-only subprocess adapter is tested with fake processes. It is not connected to the offline demo and has not been tested against a live Tirion process. There is not yet a real repository investigation, web dashboard, or SonarQube analysis.

## Owners and next steps

- **Viren — Runtime & Intelligence:** Omega orchestration, CLI, durable state and recovery, and the Tirion Fixer integration.
- **Aditya — Investigation Engine:** Investigator, Bisector, Git history/replay, isolated execution, repros and evidence.
- **Prashant — Verification & Experience:** Verifier, Scribe, reporting, CI/SonarQube and the Next.js experience.

Next, connect the investigation stages and isolated execution, then implement verification/reporting and the web experience. Validate the complete flow on an authorized real case, test interruption/recovery, and only then establish real SonarQube results and any qualifying run. Keep synthetic output clearly distinguished from real evidence throughout.

## Contracts and tests

`contracts/index.ts` is the shared source of truth for six validated contracts: `RegressionCase`, `InvestigationResult`, `PatchProposal`, `VerificationResult`, `RunEvent`, and `MorningReport`. Run `npm test` for the test suite; `npm run check` also runs typechecking, linting, tests, and the build. `npm run coverage` generates LCOV and a text coverage summary.

## Privacy

Do not commit credentials, private checkpoints, raw target output, or unreviewed evidence. Keep secrets in local environment/configuration only; `.env` files other than `.env.example`, `agents/state/`, run logs, and report output are ignored. Use only repositories you are authorized to inspect, and review and sanitize any artifacts before sharing them.

## License

[Apache License 2.0](LICENSE)

The project is built with Tirion. Omega runs the deterministic offline workflow; no live Tirion invocation or model is part of that demo. See the [team plan](PLAN.md) for milestones and submission requirements.
