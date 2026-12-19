# Runtime handoff

Use [PLAN.md](PLAN.md) §§11–15 for acceptance criteria and [README.md](README.md) for commands. This is Viren's implementation checklist. Keep automated tests offline. No demo or preflight output counts toward the overnight run.

## What works on this branch

- Omega runs the synthetic stages serially. The primary queue always runs first; reserve cases start only below the time target. A selected case stays active across a restart. The CLI queue example uses a 60-second selection window, not a delay or a scheduler.
- The Fixer takes two approved JS/TS files and evidence of a good parent, a bad culprit and both endpoints. The model supplies replacement text only. The controller constructs test and source diffs against the supplied known-bad bytes and computes their hashes. It never applies or executes model output. Content and path checks do **not** establish that code is safe or correct.
- The journal records the active case, its absolute deadline, reservations, artifact contents and stage progress. A completed Fixer step is reused. Public-facing demo events include artifact IDs, not diff contents. Do not expose the journal or private state directory to the dashboard.
- Before dispatch, the runtime reserves a worst-case amount against run, provider and case limits, withholding backup funds. One transient retry is possible only with known usage and remaining budget. A second repair requires verifier feedback. Unknown usage leaves a reservation unresolved and blocks further dispatch, including after restart. Never clear it by assuming zero.
- The default driver returns an offline example at zero cost. The opt-in preflight uses one read-only Tirion request on the built-in example in a temporary directory. It is **not** a provider billing cap or a proof of subscription coverage. Its charge stays unknown. No independent Omega model is needed for these deterministic workflow steps.

## Next integration gates

1. **Viren — headless preflight.** Confirm the runner's model route, usage terms and numeric limits with the account owner. Verify a permitted response and denied operation non-interactively. Record the real aggregate format without prompts or credentials. Map only trusted usage and pricing fields to the ledger; distinguish subscription usage, estimates and confirmed charges. Test reconciliation after interruption. Do not auto-retry unreconciled sessions.
2. **Aditya → Viren — one permitted case.** Obtain a validated manifest, endpoint observations, probe ledger and replayable boundary. Bind the two approved regular files to the known-bad SHA using the isolated executor. Reject symlinks and out-of-scope paths before reading. Do not pass target commands, a target workspace or secrets to the model. Require approval for source disclosure.
3. **Viren — verification handoff for this pass.** See [BACKEND.md](BACKEND.md). The Verifier, Scribe, report exports and receipt polling are implemented with offline tests. Supply real adapters and prove red/green, independent repro, suite and a matched target gate on a permitted case. The product's own SonarQube gate is separate. Synthetic workflows must never issue `ready_for_review`.
4. **Viren — unattended operation.** Propagate cancellation and deadlines to every real worker. Record safe retry decisions and progress, reconcile pending probes, scans and reports, and test abrupt termination at each boundary. Add reviewed manifest loading and unattended scheduling only after isolation and recovery are proven. Size the queue from measured useful work, reserve a backup budget and follow the go/no-go checks in §14.

For each integration change, run `npm run check` and the relevant interruption test. A short recovery demo uses a separate ID from any qualifying run. Never replace a failed attempt with synthetic events or combine separate runs.
