# Verification and reporting — execution plan

Viren is taking on Prashant's backend work for this implementation pass. This does not move frontend work, change review permissions, or replace Aditya's isolated executor. See PLAN.md §§5, 11–15 for the acceptance criteria. Keep target data and credentials out of Git. Do not publish, provision projects, change gates or run target code as part of the offline pass.

## Parallel work after the shared handoff

| Lane | Owner | Scope and exit test |
| --- | --- | --- |
| Integration | Lead orchestrator (GPT-6.3 Astra) | Coordinate contracts, Scribe, runtime, journal, CI and final review. Exercise failure, retry and resume through Omega without allowing a synthetic certification. |
| Verifier | Claude Sonnet 5.5 | Check the known-bad base and exact Fixer artifacts. Use injected isolated checks for baseline, expected red, identical green, independent repro and suite. Return actionable feedback only on new failures. No shell or scanner credentials. |
| Target analysis | Claude Sonnet 5.5 | Reconcile a trusted submission receipt with the intended project, base, candidate and digest. Poll the specific task and analysis, not the latest gate. Test stale, missing, timed-out and failed analyses. Never submit twice. |
| Report projection | GPT-6 Luna | Turn validated, allowlisted outcomes into one JSON and one Markdown file per run. Test deterministic replacement, privacy, unknown costs, interrupted publication and missing cases. |

## Integration sequence

1. Keep the six v1 contracts compatible. Add structured evidence to case outcomes, not raw output, model text or file paths. Use the same contract in fixtures, consumers and tests.
2. Run isolated worker tests in parallel. Wire the Verifier to the runtime's two-attempt policy and the Scribe to all outcomes. Save progress in the existing journal; do not create another source of truth. Regenerate exports on resume. Keep sample output private and labeled synthetic.
3. Add PR and main checks with root-relative LCOV and a separate trusted SonarQube Cloud check for the product. A missing credential, successful upload alone or skipped analysis is not a passing gate.
4. Review changes, run `npm run check`, `npm run coverage`, and an offline stop/resume smoke test. Record exactly what remains unproven below.

## Implementation handoff

The Verifier and report writer were built in parallel. The lead completed the target adapter after the Sonnet worker stopped. No worker has provisioned SonarQube, submitted code, or started a live target job.

- `runDemo` is always synthetic, including subscription preflight. It uses the real diff validator, deterministic test outcomes and no target scan. Checkpoint v3 deliberately rejects older snapshots. Use a fresh ID: `npm start -- demo verification-example --queue --stop-after verifier`, then `npm start -- resume verification-example --queue` after building. Reports live under `agents/state/demo/verification-example/reports/`.
- `runWithVerification` in `agents/src/runtime/workflow.ts` is a **trusted programmatic boundary**, not a live CLI switch. Supply real workers with `synthetic: false`, a non-sample driver, private `stateDir`, a separate trusted `reportsDir`, and `VerificationServices`. Keep the same service ID only while executor, environment and verification policy are unchanged. Never pass fixture or model-controlled services. Use only pre-reviewed, non-sensitive IDs.
- `plan` binds the two approved paths, target project and independently known candidate SHA to the digest of `[bad SHA, test SHA-256, implementation SHA-256]` serialized as JSON. A missing candidate blocks certification. `execute` must use Aditya's sandbox, not the controller. The current shared `ExecuteJob` still needs a patch-aware adapter: `StepRequest` distinguishes baseline, red, green, repro and suite. Enforce the signal and deadline, echo applied hashes and evidence IDs, classify setup failures separately and identify baseline/suite failures by opaque IDs. Never trust a target process to attest to its own evidence.
- `lookup` reads an existing receipt issued by the authorized target scanner. Only trust a receipt produced from the approved bytes, not a proposed task ID from a worker. For `poll`, call `pollTarget(expected, saved, { ...context, token })` inside the trusted scanner boundary. It queries the EU Cloud host and follows the exact task and analysis. No submission or branch push is implemented. A matching gate failure with named `new_` metrics can trigger one repair; this is not a general issue-by-issue baseline comparison. Match the actual account and task response format before relying on it.
- Completed verifier substeps and a pending receipt are checkpointed. A resumed run rechecks patch identity and continues polling, not submitting. Service errors without proof are unverified. The Scribe projects structured checks, opaque references and recognized skip categories, not private prose. `reports/<runId>.json` and `.md` are replaced atomically **per file**; resume regenerates both after interruption. Review before publication. Private event exports and the journal stay under the state directory.

## Product CI setup

1. Import the private product project if supported, record its assigned gate, and use CI analysis instead of simultaneous automatic analysis. Do not change gate conditions or make the repository public to bypass access limits.
2. Configure and protect the GitHub environment `sonar-product` **before enabling the workflow**. Require trusted review of the exact PR revision and workflow/scanner changes. Set `SONAR_PROJECT_KEY` and `SONAR_ORGANIZATION` as variables and `SONAR_TOKEN` as an environment-only secret. Do not share this token with tests, target scans or builds. Fork PRs need a reviewed same-repository scan. Require both `checks` and `product-gate` before merging.
3. Verify `coverage/lcov.info` import, project key, new-code definition, analysis link and the final main SHA. The web workspace currently has no scripts or source; CI runs its scripts when available. Confirm its tests contribute root-relative LCOV once populated. An offline LCOV run or a green build is not a gate pass.

References: [SonarQube Cloud GitHub Actions](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/github-actions-for-sonarcloud), [coverage](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/test-coverage/javascript-typescript-test-coverage), [gate waiting](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/other-cis), and [SonarSource's illustrative task-to-gate API flow](https://api-docs.sonarsource.com/content/home/usage-examples/check-analysis-quality-gate) (Server example, not proof of Cloud compatibility).

## Live gates (not satisfied by fixtures)

- Aditya: provide an approved manifest and pinned files, and demonstrate safe execution of test-only and combined changes in disposable isolation. No controller fallback.
- Viren: confirm the private product project, assigned event gate, trusted scanner access and separate authorized target project. Establish the target baseline and obtain a trusted scanner receipt for the exact candidate. Never upload an unapproved repository.
- Joint: prove red/green and a matched gate on a real case, demonstrate interruption during analysis and publication, reconcile the report with the run log, and verify the submitted main SHA. Keep real overnight evidence and recorded recovery separate. Demo production and frontend work are outside this implementation pass.
