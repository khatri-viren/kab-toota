# Kab Toota — non-UI integration plan

Planning baseline: `main` at `405ef88`, Dec 20, 2026 (IST). This is a work order, not a record of completed tests. [PLAN.md](PLAN.md) §§10–15 define acceptance; [RUNTIME.md](RUNTIME.md), [BACKEND.md](BACKEND.md) and [cases/README.md](../cases/README.md) describe existing components. No changes to `web/`. Keep the JSON/Markdown handoff usable without a dashboard.

**First deliverable:** Omega runs `mustache-indented-partial-lambda` from a reviewed manifest, proves the culprit and passing parent, and produces a repair for human review with a failing-then-passing test, independent repro, suite, and matching target scan. Also show a case it refuses to certify. Only then scale to unattended operation.

## Starting point and constraints

- Reuse `createEngine`, the Docker executor, `runWithVerification`, `generateRepair`, `verifyWithProgress`, `pollTarget`, the journal and the Scribe. The diagnosis-only `live` CLI now invokes the real investigator/bisector against reviewed local manifests and mirrors; it does not run repair, verification, models or target scans. Keep it distinct from synthetic `demo` and model `preflight`.
- The product gate passed on `405ef88`. It does not certify any target. Target submission, credentials, account capabilities and source disclosure still need independent confirmation. No repository access or upload is implied by the presence of a manifest.
- Workload is a launch risk: three published **investigation-only** timings total 54 seconds. They cannot be used as complete-case measurements. Start sourcing useful extra work immediately.

## Orchestration and ownership

The lead orchestrator (GPT-6.3 Astra, lead only) owns integration order, contracts, shared interfaces, runtime/journal glue, root config, CI, dependency changes and final review. The lead delegates implementation to scoped module owners, integrates compatible work, and owns cross-module changes; implementation is not presumed complete. Viren owns runtime and verification/reporting backend for this pass. Aditya owns executor safety, case admission and independent labels. Prashant coordinates real footage and final presentation. These development assignments are separate from the five Omega roles.

Use at most **three concurrent writers**, each on an isolated branch/worktree based on the same agreed contracts. Before assigning work, check open PRs and coordinate with Aditya: consume his patch or assign its implementation, never both. One writer per module and test file. No subagent changes shared contracts, accesses credentials, uploads source, incurs live provider charges, pushes, merges or launches the overnight run. Blocked agents return the missing input; do not silently substitute models.

Every handoff: base SHA, owned files, behavior and failure cases, exact checks and results, remaining risks and any skipped live checks. The lead reviews diffs, integrates one compatible change at a time, and reruns affected tests. Reassign a freed slot immediately when dependencies are met; no need to wait for all three writers.

## 0. Lead first — agree the interfaces before parallel edits

- [ ] Confirm the runner, Docker and pinned image, case mirror and locked dependencies. Agree the permitted source/test paths at Mustache's `bad` SHA, a trusted command for the new test, and its expected failure. The external repro is read-only and independent of that test. If this case cannot be shared or scanned, use it for investigation only and select a permitted team-controlled sample for repair.
- [ ] Confirm separate permission for model disclosure and target scanning, the team-controlled destination, project key and baseline, and a dedicated target credential available only to the scanner. Keep the `sonar-product` secret in GitHub. Confirm provider, noninteractive authentication, usage accounting and numeric case/provider/run limits with backup capacity. Unconfirmed inputs block live calls, not offline implementation.
- [ ] Add paired success/failure fixtures at the handoffs below. Extend existing types only where needed, with consumer agreement, schema checks and checkpoint compatibility tests. Lock the shared change before starting dependent writers.

| Handoff | Contract to prove |
|---|---|
| Omega → engine | One run/case identity, absolute deadline, cancellation, progress and pinned environment. Preserve the endpoint verdict and evidence: a bare `false` currently skips bisect and loses the reason. Keep the runtime journal authoritative for stage decisions; use the engine ledger for probe replay. |
| Investigation → repair | Reopen restricted history at `bad` for approved regular-file bytes; the engine deletes its temporary history after each stage. No full mirror, answer key, later history or target commands in model context. |
| Verifier → Docker | Adapt `StepRequest` to isolated execution, not arbitrary shell input. Bind each job, build output and evidence to environment, base, applied digests and step. Never reuse an unpatched build as patched output. Distinguish expected failure, setup error, timeout and cancellation. |
| Verifier → scanner | Prepare a stable candidate identity before verification; submit only validated bytes after test checks pass. Add a separate submission operation and durable intent/receipt around the existing read-only `lookup` and `poll`. Missing or uncertain submission is not permission to submit again. |

## 1. Parallel implementation tickets

Each ticket includes its own offline tests. Paths below are under `agents/src/` unless noted. Sizes are relative complexity, not promises of elapsed time.

| Start | Agent / model | Exclusive work and acceptance |
|---|---|---|
| A1 • L | Investigation bridge — Sonnet 5.5 | New live worker adapter and integration tests. Bind `createEngine` to real Omega stages; check endpoints twice, first-parent boundary, skips and evidence. Only `identified` with proof advances. Send flaky, ambiguous, invalid and untestable cases to Scribe without a paid call. |
| A2 • L | Sandbox — Aditya or Sonnet 5.5 | `execution/` implementation and Docker tests. Support baseline, test-only red, combined green, independent repro and suite in fresh isolated workers. Reject mismatched bytes, unsafe paths and altered repros. Never execute target code on the controller. Return trusted applied hashes, failure IDs and evidence references. |
| A3 • L | Target analysis — Sonnet 5.5 | `integrations/sonar/` and scanner tests. Build trusted preparation, baseline comparison, submission and receipt reconciliation around existing polling. Bind project, base, candidate SHA, patch digest, task and analysis. Exercise stale analysis, denial, timeout and interrupted submission. No upstream pushes or target scripts with credentials. |
| B1 • L | Live repair — Sonnet 5.5 | `fixer/`, `integrations/tirion/`, `runtime/repair.ts` and repair tests. Consume approved input fixtures, then A1 evidence. Use a non-sample driver, separate hashed diffs, trusted usage settlement, and bounded retry with actionable feedback. Exercise malformed output, denied operation, quota and unknown usage. |
| B2 • M | CLI and runner — GPT-6 Luna | `cli/` and CLI tests. Review and extend the diagnosis-only live start/resume and queue selection for the full verified workflow. Keep it separate from demo/preflight; reject incompatible fingerprints and fixture inputs. Lead owns cross-stage composition, budgets, deadlines, signals and reserve selection. |
| B3 • M | Reports — GPT-6 Luna | `scribe/`, `reporting/` and report tests. Emit consistent sanitized JSON/Markdown for every outcome, including evidence, uncertainty, costs, retries, interruptions and next human action. Keep private journal and raw logs out; regenerate idempotently. |
| C1 • M | Corpus and evaluation — GPT-6 Luna with Aditya | Start read-only candidate research immediately; use the first free writing slot for approved `cases/` and `evaluation/` changes only. Validate licenses, pinned inputs, signatures, clean endpoints and offline suites. Keep the answer key entirely outside agent access. Prepare timing and blind scoring using existing tools. |
| C2 • M | Recovery QA — Sonnet 5.5 | After integration, own new cross-process tests only. Inject failures at the boundaries below and compare with an uninterrupted control. Lead fixes shared runtime defects; each component owner fixes their module. |
| C3 • S | Runbook — GPT-6 Luna | Maintain README and handoff docs as CLI contracts stabilize. Verify syntax against code and manifests; cover diagnosis-only start, stop, resume, audit, reports and unsupported claims. No secrets or invented commands. |

**Dispatch order:** A1/A2/A3 first. If Aditya is already delivering A2, use that agent slot for B1. Start B1/B2/B3 against agreed fixtures as slots open. Run C1 in parallel with human case preparation. C2 and C3 follow the first integrated build. The lead owns all cross-ticket edits, including any additional event fields and the single-run lock.

## 2. Integration and testing — do not wait for all tickets

- [ ] **A1 + lead:** run Mustache through Omega up to diagnosis with Docker, without paid calls. Verify two good passes, two matching bad failures, candidate and parent evidence; resume after a saved probe without repeating it. Verify a negative case goes straight to Scribe. Log only safe progress and evidence IDs.
- [ ] **A2 + B1 + lead:** first exercise the executor with a reviewed offline patch, then a permitted headless Tirion proposal. Record the existing suite baseline at `bad`. Require the test-only patch to fail for the regression, freeze that test, then run it with the implementation, external repro and suite. Repeat red if the test changes. Setup failures cannot prove red. Prove denial fails closed, and unresolved usage blocks further paid calls.
- [ ] **A3 + B2 + B3 + lead:** establish a real known-bad target baseline and verify the account supports the intended analysis. Run the full CLI path. Check one exact matching target gate and the two report formats against the log. Never certify synthetic, stale, failed, missing or timed-out evidence. Only `needs_work` with actionable feedback permits a second proposal; no automatic merge. Test retry and blocked outcomes offline if not encountered live.
- [ ] **Every integration:** `npm run check` and `npm run coverage` from the repo root. Separately run `KAB_DOCKER=1 npx vitest run docker --no-file-parallelism` on the prepared runner. Count skips explicitly. Test isolation, no network or credentials in target workers, resource limits, orphan cleanup and cancellation. Stop on an isolation failure. A fixture pass, a skipped Docker suite or a product scan is not live target proof.
- [ ] **C2:** separate short runs, including one abrupt kill. Interrupt build, a saved probe before Git advances, model call/patch write, pending scan and report publication. Resume the same ID with unchanged inputs. Verify no repeated completed probes, paid calls, uploads or report rows. Corrupt artifacts, changed configuration and concurrent resumes must fail safely. Capture genuine recovery footage under its own ID.

## 3. Launch and submission checkpoints (IST, 2026)

| Target from the team plan | Required evidence / stop condition |
|---|---|
| Dec 20 midday / evening | Diagnosis through Omega, then one complete real case. If blocked, narrow to one supported target family; do not relax tests, isolation or gate conditions. Capture real Tirion development footage now. |
| Dec 21 noon–17:00 | Verify all five stages, multiple cases including a failure, recovery and no-prompt operation. On the actual runner use `projectTiming` with fastest credible complete samples: **≥420 primary minutes plus separate reserve**. Discount likely early exits. Add useful cases or justified compatibility checks, never idle waits or identical reruns. |
| Dec 21 18:00 / 20:00 | Go/no-go: power, sleep prevention, disk, clock, caches, service access, bounded costs, private storage, terminal-independent execution. Freeze release SHA, manifests, environment, limits and queue after a clean rehearsal. No launch with missing proof, insufficient work or unresolved spending. |
| Dec 21 21:00 | Viren starts a fresh run. Omega advances serially without prompts, edits, restarts or queue changes. Log UTC time, increasing sequence, case/stage progress, evidence IDs, retries, skips, costs and outcomes. No operator intervention; a safety stop ends the attempt. |
| Dec 22 morning / 21:00 backup | Audit **≥21,600 consecutive unattended seconds** and substantive work against event sequence, artifacts, charges and report. Preserve short attempts separately; use a fresh full backup if needed. Never splice runs. Freeze predictions and patch hashes before Aditya opens private labels. Report exact/wrong/inconclusive counts and verified repairs per attempt set. |
| Dec 23 by 18:00 (deadline 23:59) | All three check the clean clone, registration, attribution, public links and video ≤3 minutes. Review a sanitized export for `runs/<runId>/events.jsonl`, reports and separate recovery evidence; these paths are ignored by default, so verify the approved files are actually accessible. No private state, tokens, raw logs or sensitive footage. Check the unchanged product gate on the exact final `main` SHA. Viren submits links and feedback, retains the receipt. |

P0 is the verified repair, recovery and qualifying evidence. Defer extra providers, richer analytics, hosting and optional promotion first. If a milestone slips, report the failed check and owner; do not promote a rehearsal to a qualifying run.
