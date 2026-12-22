# Kab Toota

Finds the commit that introduced a regression, proposes a fix with a test, and writes a morning report. Built for the Night Shift 2026 hackathon.

Shared team rules and module owners, which also apply here:

@AGENTS.md

One correction to those rules: the GitHub repo is already public, so treat anything committed as published.

## Commands

Run from this directory. Node 24.8.0 (`.nvmrc`), npm 11.6.0.

```sh
npm ci                                             # install; use the root lockfile
npm run check                                      # typecheck, lint and build agents and contracts; run all tests
npx vitest run agents/tests/verifier.test.ts       # one test file
npm run coverage                                   # the LCOV report SonarQube reads
npm start -- demo <run-id>                         # offline synthetic demo; build first, use a new ID
npm run --workspace web dev                        # website on port 3000
npm run --workspace web typecheck
npm run --workspace web build
```

`npm run check` runs the website's tests but doesn't typecheck or build it. After changing `web/`, run its typecheck and build too.

Website tests live in `web/tests/`. They run the real components against the stand-in browser in `web/tests/support/browser.ts`, which must be imported before any component.

Docker tests are skipped by default. `KAB_DOCKER=1 npx vitest run docker --no-file-parallelism` runs them and needs Docker.

## How it fits together

Omega runs five stages in order for each case: **Investigator → Bisector → Fixer → Verifier → Scribe**. A case without a proven culprit goes to the Scribe without a model call.

| Path | What it holds |
|---|---|
| `contracts/index.ts` | Zod schemas shared by every module |
| `agents/src/runtime/` | Omega workflow, journal, queue, budgets, resume |
| `agents/src/cli/` | `demo`, `resume`, `preflight`, `live` and `audit` commands |
| `agents/src/investigator/`, `bisector/`, `git/` | Endpoint checks and commit search |
| `agents/src/execution/` | Docker sandbox, the only place target code runs |
| `agents/src/fixer/`, `integrations/tirion/` | Patch proposals through Tirion |
| `agents/src/verifier/`, `integrations/sonar/` | Before/after tests and the target scan |
| `agents/src/scribe/`, `reporting/` | JSON and Markdown reports |
| `agents/src/evaluation/` | Audit, case qualification, blind scoring |
| `cases/` | Regression manifests and repros |
| `runs/` | Reviewed, sanitized run evidence |
| `web/` | Next.js landing page |

## Rules that are easy to break

- **Live runs:** don't start `live` or `preflight` unless asked. `preflight` and `live --repair` use real model quota, and `--sonar-case` uploads code.
- **Run evidence:** never edit, merge or relabel files in `runs/`. A resumed or synthetic run can't count as the six-hour run.
- **Run state:** don't delete `agents/state/` or reuse a run ID. It is private, ignored by Git, and holds the journal and mirrors.
- **Active run:** while a qualifying run is going, don't change or commit in the checkout it runs from.
- **Answer keys:** don't look for culprits or upstream fixes, or mention them in `cases/`, comments or commit messages. Scoring is blind.
- **Quality gate:** never weaken the SonarQube gate. Its conditions cover `web/` as well as the agents.
- **Contracts:** when a schema changes, update its types, fixtures and consumer tests together.
- **Website:** read `web/AGENTS.md` before editing `web/`. This Next.js version differs from older ones, and its guides are in `node_modules/next/dist/docs/`.

## Where to look

- `docs/STATUS.md`: what's done and what's left, dated
- `docs/PLAN.md`: acceptance criteria, timeline and submission checklist
- `docs/SIX-HOUR-RUN.md`: launching, auditing and publishing the qualifying run
- `docs/RUNTIME.md` and `docs/BACKEND.md`: runtime, verification and CI details
- `cases/README.md`: preparing and admitting cases
