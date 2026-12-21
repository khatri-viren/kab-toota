# Night Shift 2026: Team Plan

**Project:** The Regression Archaeologist, repo name `kab-toota` ("Ye kab toota tha?" — "When did this break?")
**Hackathon:** WeMakeDevs Night Shift. It runs from Dec 17, 2026, 12:01 AM IST to **Dec 23, 2026, 11:59 PM IST**.
**Team:** Viren, Aditya, Prashant
**Written:** Dec 19, 2026

---

## 1. What we're building

Start with a permitted repository, a known-good commit, a known-bad commit and a command that reproduces the bug. By morning, a developer should know **which commit broke it, or why we can't tell yet**. Show the evidence, a proposed patch and regression test when available, and the next decision for a human. Never merge automatically.

**How to use this plan:** §7 sets daily exit criteria, §8 is the submission checklist and §9 is the first session. §§10–15 specify how to run and judge the investigation. These are planned checks, not results. Only mark one complete with evidence from the actual project.

There are five agents. They run on Omega.

1. **Investigator.** Checks that the repro passes at the good commit and fails, for the expected reason, at the bad one.
2. **Bisector.** Lets `git bisect` choose the next commit to try. It builds and tests that commit and saves the result. It also records which commits couldn't be tested and which ones are true failures.
3. **Fixer.** Gives Tirion the suspect commit, the repro and the evidence, and asks it for a fix.
4. **Verifier.** Confirms the regression test fails before the patch and passes after it. Then runs the existing tests and SonarQube.
5. **Scribe.** Writes the morning report. It covers the first failing commit (or the remaining range of candidates), the fix, how uncertain the result is and links for review.

### Scope and cut line

- **Qualification:** protect every item in §3, even if everything optional is cut.
- **Product minimum:** one supported JS/TS environment, a serial queue of vetted regressions, all five Omega roles, restartable Git probes, and one real end-to-end repair on an authorized target. Demonstrate a failing test before the change, passing tests and a matching SonarQube result after it. Produce an honest report for every case, including failures. One working repair proves the path, **not** six hours of work.
- **If behind on Dec 20:** narrow to one compatible family of repos or a permitted sample app with real history. Prioritize stable cases, the repair loop, recovery and a readable JSON/Markdown handover. Cut hosted deployment, live updates, rich history and visual polish before cutting verification. A diagnosis-only case is useful, but don't present it as a verified fix.
- **Not in scope:** arbitrary remote commands, inferring repros from issue text, supporting every language, autonomous upstream PRs or merges. No need for a distributed scheduler.

The original idea notes stay outside this repo. Keep the [README](../README.md) self-contained so judges can run the project without reading the plan.

## 2. Who owns what

Each person owns a working component, its tests and its documentation. Agree on the interfaces together in the first 60–90 minutes (§9), then build in parallel. Nobody needs to wait for another agent to be finished.

| Owner | Responsibility | Independent proof before integration |
|---|---|---|
| **Viren — Runtime & Intelligence** | Omega orchestration, queue, scheduling, CLI, durable state, recovery, events, budgets and the headless Tirion **Fixer**. | Run the workflow with deterministic stand-ins and a real Fixer on a permitted sample. Interrupt and resume it without repeating completed work. Show the log, retry decisions and spend. |
| **Aditya — Investigation Engine** | **Investigator** and **Bisector**, Git history and replay, isolated execution, repros, failure classification, case sourcing, ground truth, accuracy and timing. | Run a real case without Omega orchestration or the UI. Return endpoint evidence, probe and skip history, timings and a confirmed boundary or an honest inconclusive result. |
| **Prashant — Verification & Experience** | **Verifier** and **Scribe**, patch acceptance, SonarQube feedback, CI and coverage, JSON/Markdown reports, Next.js timeline and history, demo production. | Use a sample patch and labeled fixtures to demonstrate accepted and blocked outcomes, test evidence, gate handling and a readable report. Verify a real target scan separately before certifying a patch. |

### Working agreements

- **One executor:** Aditya owns the sandbox and the safety of each job. Prashant chooses which checks establish a valid fix and calls that executor. Viren supplies deadlines, cancellation and event recording. Use a test double until the executor is ready; never bypass isolation to run target code.
- **One recovery record:** Viren owns the journal and resume logic. Aditya supplies replayable Git decisions. Prashant supplies scan identities and repeatable report generation. Each tests interruption at their boundary; Viren tests the entire restart (§13).
- **Small reviewed changes:** use short-lived feature branches and merge working increments throughout the day. Viren reviews verification and feedback, Aditya reviews runtime recovery, and Prashant reviews investigation evidence. Get affected consumers' agreement before changing a contract. Update its schema, types, fixtures and consumer tests together.
- **Shared files:** Viren coordinates root configuration, dependencies, the lockfile and `.env.example` changes one at a time. Prashant owns CI configuration; everyone fixes failures in their own modules. Record these boundaries in the public repo's Tirion instructions and CODEOWNERS (§6).
- **If blocked or ahead:** flag the missing input at the next integration check and continue with fixtures. Help with qualification blockers first, then integration, real cases and reliability. If the queue is short, help Aditya validate cases before adding features. Otherwise Viren extends recovery and cost diagnostics, Aditya expands compatibility checks, and Prashant improves evidence navigation and the demo.

## 3. Rules we must meet

**Event requirements** — check against the [rules](https://www.wemakedevs.org/hackathons/nightshift/rules) and [overview, judging and FAQ](https://www.wemakedevs.org/hackathons/nightshift).

- [ ] Everything (code, agents and the SonarQube project) is **created during the hackathon**.
- [ ] We **build with Tirion**, and Tirion is the main tool. Any other AI tools we use get listed in the README.
- [ ] The **agents run on Omega** and work on a real repo we have permission to use. A personal project, authorized fork or sample app is fine.
- [ ] The GitHub repo is **public** and has an **open-source license**, a **README** explaining the agents and how to run them, and **no committed secrets**.
- [ ] The `main` branch passes the event's **SonarQube Cloud quality gate**, which we can't change or weaken. This applies to the frontend as well.
- [ ] The agents work **unattended for at least six consecutive hours** within the event, with a timestamped log in `runs/`. Answering a prompt counts as intervention. Record the deliberate interruption in a **separate run** (§14).
- [ ] The project passes the **pull-the-plug test**: stop it mid-job, restart it, and it continues from the last saved step. The judges run this test themselves on the top finalists.
- [ ] Submit a **demo video of 3 minutes or less** showing Tirion building the project, Omega agents working and recovery, plus the project links, log and feedback form (§8).
- [ ] All three of us are **registered with WeMakeDevs accounts**, each on only one team (maximum four members).
- [ ] Work on personal time and equipment. No employer code, data or secrets, recycled projects, fake logs or staged demos. Follow the event Code of Conduct.

**Our implementation choices, not extra eligibility rules:** use the starter prompt's `@future-agi/omega-*` packages and `.env.example`, a single npm workspace root, CI coverage reporting, a separate recovery recording and a seven-hour workload target. The published rules don't specify a numeric coverage threshold.

## 4. Judging (100 points)

| Points | Criterion | Judged by |
|---|---|---|
| 25 | How well we used Tirion and SonarQube | Sonar |
| 25 | How well we used Omega | Future AGI |
| 20 | How well the two tools work together (this breaks ties) | Sonar and Future AGI |
| 20 | Whether a real team would leave it running | WeMakeDevs |
| 10 | Demo video | WeMakeDevs |

A project that uses only one of the two tools can't win. Each team can win one cash prize: $1,500 for best use of both tools, or $1,000 for either single-tool award. Bonus prizes include **Best Morning Report** (AirPods for each team member) and **Best social post**. For the social prize, the post goes on both X and LinkedIn and tags Sonar, Future AGI and WeMakeDevs before the deadline.

For the tie-breaker, show a trace from Omega's diagnosis to Tirion's patch, the exact analysis that checked it and Omega's decision. Capture real issues and resolutions as they occur; don't manufacture a failing gate. For trust, show a case the system declined to certify and explain why, if one occurs.

## 5. Tools and setup

### Tirion (all three of us)

- Tirion is **free while it's in beta**, but each of us has to connect a model to it.
- Install: `curl -fsSL https://raw.githubusercontent.com/tirioncode/tirion/main/install.sh | sh`. There's also a desktop app.
- Model options: sign in with a ChatGPT or GitHub Copilot account (no extra cost if you already pay for one), use an API key (you pay per use), or run a local model through Ollama or LM Studio (free, but weaker).
- Useful commands: `/build` (the default, for making changes), `/ask` (read-only questions), `/diff`, `/review`, `/cost`. `tirion --prompt` runs it without a chat window, from scripts.
- **Repo initialisation and scaffolding go through Tirion.**

### Omega (all three agent developers)

- Needs Node.js **22.18 or later**.
- Use the pinned Node 24.8.0 (`.nvmrc`) and npm 11.6.0. Run `npm ci` at the repo root and `npm run omega -- --version` to check the project-local Omega CLI (1.5.0). No global installation or model login is needed for the offline demo. Use `npm run omega -- setup` for interactive provider setup only after choosing a live model and budget.
- The `agents` workspace uses `@future-agi/omega-core`, `@future-agi/omega-sdk` and `@future-agi/omega-memory`. Keep `web` in the same npm workspace tree. Don't use the `@omega` scope or run a second `omega init`. Commit one root lockfile.
- Reference recipes from the cookbook at github.com/future-agi/omega:
  - **#39** for saving progress and recovering from a crash. We need this for the pull-the-plug test.
  - **#41** for running an agent every night.
  - **#46** for a planner, solver and verifier team.
  - **#52** for running a coding agent's command line as a worker, which is how the Fixer will call Tirion.

### SonarQube Cloud

- Import `kab-toota` through GitHub. Record the assigned gate, conditions, new-code definition and first analysis link. Confirm the event gate with the organizers if unclear; never change it to get green.
- Use [CI-based JS/TS coverage](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/test-coverage/javascript-typescript-test-coverage), not simultaneous automatic and CI scans. On PRs to `main` and pushes to `main`, check out full history, install from the lockfile, lint, typecheck, test both workspaces and build. Generate LCOV with root-relative paths including `agents/` or `web/`. Configure `sonar.javascript.lcov.reportPaths` with both reports and verify both appear on real code.
- Use short-lived branches and reviewed PRs. Require green CI and the matching gate before merging; a successful upload isn't a gate result. Keep scanner credentials in the trusted scan step, never in untrusted PR builds. If a PR cannot be scanned, hold it for a trusted review and scan. Recheck the final `main` SHA after publishing evidence. **Target patches use a different project** (§12).

### Model costs

- For Tirion, each person uses their own ChatGPT or Copilot sign-in where possible.
- For Omega, use one capped project key on the runner. Store credentials in a local secret store or ignored `.env`, with placeholder names only in `.env.example`. Don't share personal logins. Confirm headless Tirion's provider on the actual runner; it can reuse a configured profile. Track both tools' quotas and costs, even when billed separately (§11, §14).

## 6. Proposed repo layout

`kab-toota/` is the Git root. The shared plan and supporting Markdown now live under `docs/`. The original local snapshot and idea notes are not required to clone or use the project. Start private; only switch to public with explicit approval, in time for the event gate and submission.

```
night-shift/                    # working folder (not a repo)
├── PLAN.md
├── Night-Shift-2026-Ideas.md
└── kab-toota/                   # GitHub repo, initially private
    ├── docs/                 # shared plan and moved project documentation
    │   ├── PLAN.md           # shared team plan
    │   ├── BACKEND.md
    │   ├── INTEGRATION.md
    │   ├── RUNTIME.md
    │   ├── cases/            # case documentation
    │   ├── runs/             # rehearsal reports
    │   └── web/README.md
    ├── agents/
    │   ├── src/
    │   │   ├── runtime/      # Viren: queue, journal, events, budgets and recovery
    │   │   ├── cli/          # Viren
    │   │   ├── fixer/        # Viren
    │   │   ├── investigator/ # Aditya
    │   │   ├── bisector/     # Aditya
    │   │   ├── git/          # Aditya
    │   │   ├── execution/    # Aditya: shared isolated job runner
    │   │   ├── evaluation/   # Aditya: scoring after predictions are frozen
    │   │   ├── verifier/     # Prashant
    │   │   ├── scribe/       # Prashant
    │   │   ├── reporting/    # Prashant
    │   │   └── integrations/
    │   │       ├── tirion/   # Viren
    │   │       └── sonar/    # Prashant
    │   ├── tests/            # mirror source ownership; Viren coordinates end-to-end tests
    │   ├── state/            # private checkpoints and artifacts (gitignored)
    │   └── package.json
    ├── web/                  # Next.js frontend (Prashant)
    │   ├── tests/            # fixtures, timeline, report and access boundaries
    │   └── package.json
    ├── contracts/            # shared: schemas/, types/, fixtures/ and tests/ (§15)
    ├── cases/                # Aditya: approved manifests and external repros
    ├── runs/                 # Viren: sanitized runtime events
    ├── reports/              # Prashant: public-safe JSON and Markdown handovers
    ├── .github/workflows/    # Prashant: CI and SonarQube analysis of kab-toota
    ├── package.json          # npm workspaces and shared check commands
    ├── package-lock.json
    ├── sonar-project.properties  # Prashant
    ├── .gitignore            # secrets, state, worktrees, raw output, builds, coverage
    ├── .env.example
    ├── LICENSE               # Apache-2.0
    ├── README.md
    └── CODEOWNERS            # per-module owners above; contracts/ shared by all three
```

Analyze both `agents/` and `web/`; classify tests separately. Keep target checkouts, dependency caches and the hidden answer key outside the public repo. Ignore raw evidence by default. Only publish reviewed, sanitized files; never commit a live checkpoint or a credential, even temporarily.

## 7. Timeline

| Date (IST) | Viren — Runtime | Aditya — Investigation | Prashant — Verification & Experience |
|---|---|---|---|
| **Sat Dec 19** | Bootstrap the repo and Omega workflow, persist events, test headless Tirion with stand-ins for other stages. | Start the case backlog, sandbox and Git utilities. Time one real repro at both endpoints. | Connect CI and SonarQube, check target scan access, scaffold the Verifier and render a fixture report in Next.js. |
| **Sun Dec 20** | Connect the real investigation, test restart and retries, and generate a Tirion patch. | Finish bisect, skip classification and replay. Aim for three vetted cases; estimate workload and reserve. | Prove red/green tests and target analysis. Connect Scribe and test the timeline against ambiguous, interrupted and failed runs. |
| **Mon Dec 21** | Test costs, deadlines and failure handling. Coordinate preflight, freeze the execution SHA and launch. | Validate labels, benchmark real cases and prepare the reserve queue. | Verify real patches, resolve gate issues, connect live exports and check coverage for both workspaces. |
| **Tue Dec 22** | Audit the run, fix blockers and perform a separate recovery demonstration. Prepare the backup run. | Score frozen results, investigate misses and validate backup cases. | Reconcile reports with evidence, record the recovery demo and assemble genuine development footage. |
| **Wed Dec 23** | Audit any backup, finish run instructions, publish evidence, complete feedback and coordinate submission. | Document repros and evaluation, test a clean clone and audit the published evidence. | Verify the final `main` gate, finish the ≤3-minute video and publish both social posts if entering the bonus. |

### Integration checkpoints (IST)

- **Dec 19, end of day:** demonstrate the three independent components from §2. Exchange one validated example per interface and record any blockers.
- **Dec 20, midday:** run a real investigation through Omega. **Evening:** attempt the first complete case through all five agents, from the real repro to Tirion's patch, tests, target scan and report. Identify the first broken handoff and fix it before adding scope.
- **Dec 21:** by **12:00** confirm the five-agent path works; **15:00** check multiple real cases; **17:00** finish failure and restart tests; **18:00** run §14 preflight; **20:00** freeze the qualifying version and queue; **21:00** start the unattended run. No major features after preflight.
- **Dec 22, 21:00:** reserve a fresh full backup run, independent of the recorded recovery test.
- **Dec 23:** all three verify the public links, evidence and video independently. Viren submits by **18:00**, ahead of the **23:59** deadline.

**Decision points:** If the first case won't build on Saturday, switch to a smaller permitted repo that day. If the workload projection or repair path fails Sunday, apply the cut line in §1 and spend the time on the backlog and end-to-end tests. If Monday's preflight fails, fix the blocker before starting; don't count a rehearsal. Keep the backup window free. Capture genuine Tirion development footage from day one, not just during final editing.

## 8. What we submit

Submitted on the WeMakeDevs project page before the deadline:

- [ ] Public repo URL. From a fresh clone, verify the license, setup, placeholder environment, agent roles, supported cases, cost limits, other AI tools, known limitations and exact commands for start, stop, resume and viewing results. Include one short reproducible recovery case.
- [ ] SonarQube Cloud project link showing the unchanged event gate passing on the **submitted `main` SHA**, not the target repo's scan.
- [ ] Link to one reviewed `runs/` log with ≥6 consecutive unattended hours, its report, run ID, execution SHA, timestamps and elapsed time. Link the separate recovery evidence by its own ID. Check both for secrets and inaccessible links.
- [ ] Working video ≤3:00. Suggested edit: **0:00–0:25** problem and Tirion building; **0:25–1:00** Omega handoffs and overnight timestamps; **1:00–1:40** genuine interruption and resume with the same ID; **1:40–2:25** patch, red/green test and distinct gate results; **2:25–2:50** report, uncertainty and human decision. Label cuts and different runs. Show actual outcomes only.
- [ ] Feedback form for Tirion and Omega: what worked, what broke and what's missing. Open all public links signed out, confirm playback and retain the submission receipt.
- [ ] Optional social prize: mention Night Shift and tag Sonar, Future AGI and WeMakeDevs on **both** X and LinkedIn before the deadline. Submit both links. Optional draw: star Omega on GitHub before close.

## 9. First session checklist

**Before kickoff:** everyone confirms registration, personal equipment and model access. Agree on rights to the target and the spending ceiling. Install the toolchain (§5). Capture real Tirion development footage without exposing credentials.

**First 60–90 minutes together:**

1. Start from the private `kab-toota/` repository initialized through Tirion. Viren coordinates team access separately. Keep ignore rules in place **before** adding secrets. Add `.env.example` and module-level CODEOWNERS during scaffolding. Check private-project SonarQube availability before relying on it; if it requires public visibility, request approval first.
2. Agree on the six v1 contracts and shared executor (§15). Each producer supplies a minimal success and failure example. Consumers confirm the fields they need, including how to signal missing evidence and cancellation. Commit those fixtures and the shared types before splitting up.
3. Agree on root dependency changes, feature branches and the review rotation (§2). Start parallel work immediately; don't wait for the entire pipeline or a live dashboard.

**Then in parallel:** Viren runs a simulated workflow and checks real headless access. Aditya proves one good/bad pair, tests isolation and records timings. Prashant saves the event gate conditions and first CI scan, checks target analysis (§12) and renders a report without private state. Use timings and costs for sizing, not as qualifying evidence.

## 10. Cases and ground truth

**Admission.** Start with a small, reproducible JS/TS build. Prefer documented regressions with a single transition on a linear history. For each candidate record permission/license, immutable repository identity, full good and bad SHAs, pinned runtime and dependencies, build/test argument lists, an external repro, expected failure signature, timeout and estimated cost. Reject unsupported histories or a good SHA that isn't an ancestor of bad. Keep a separate short demo case. Aim for three well-established cases first, then eight or more; §14 decides how much work is enough.

**Blind evaluation.** Independently establish the introducing SHA by checking historical evidence and reproducing the transition from its parent. The later *fix* is not the answer. Keep labels, later fixes, issue links that reveal the answer and evaluator notes outside all agent inputs. Supply an isolated history ending at the bad SHA, without later refs, remotes or unrelated objects. Give agents no browsing access to upstream. Cases without independent labels can be investigated but don't count toward accuracy.

**Decision rules:**

1. Run the same immutable repro twice at each endpoint in clean environments. Require two passes at good and two matching failures at bad. Inconsistent results → `flaky`; wrong signature, missing prerequisites or wrong endpoint → `invalid` or `untestable`. Stop that case, not the queue.
2. Let [Git bisect](https://git-scm.com/docs/git-bisect) choose revisions. A pass is good; **only** the expected failure is bad. Unrelated errors, builds that cannot run and exhausted timeouts are skips, never proof of a regression. Save the reason. If a repeated observation conflicts, stop and flag it.
3. Confirm the candidate fails and its parent passes with the same repro, reusing matching completed evidence. If skipped neighbors leave multiple candidates, publish the set. If the bug disappears and returns, request a narrower interval. Don't offer an exact culprit or start automatic repair on ambiguous evidence.
4. Freeze predictions and patch hashes before revealing labels. Publish counts for exact, wrong, ambiguous (including whether the set contains the answer), flaky, invalid and untestable. Report exact matches / all labeled cases, verified repairs / attempted repairs, total cases, elapsed time and cost. Count each case once for accuracy, not once per environment or retry. Report the demo separately.

## 11. Execution boundaries and limits

**Trusted controller:** Omega owns the queue, state and policy. It accepts only pre-reviewed manifests, not shell text from a web request or model. Resolve pinned inputs and prefetch approved dependencies before the unattended run. Treat repo files, build output and model responses as untrusted data, never as permission to run a command.

**Disposable workers:** use a fresh, non-root sandbox per build/test with read-only inputs, a scratch checkout, bounded CPU, memory, disk, processes and wall time. No host home, agent state, Docker socket, credentials, writable shared cache or network. Run dependency scripts only inside isolation. Kill the entire job on timeout. Never clean or reset a developer's checkout. If a case needs live services or cannot run isolated, skip it.

**Separate privileges:** the Fixer gets a clean copy of the bad tree, limited evidence and only its model connection. Keep repository scripts out of the credentialed process. Limit edits to approved source and test paths. Reject changes to the repro, CI, secrets, permissions, scanner settings, symlinks or paths outside the checkout. A trusted scanner handles uploads separately; no target code executes with scanner credentials. No direct upstream writes. Only allow approved source to leave the machine for a model or analysis service.

**Headless preflight:** use [Tirion's script mode](https://www.tirioncode.com/docs/automation/) with `--prompt`, an explicit working directory, `--format result-json`, `--timeout` and `--prompt-permission-mode fail-on-ask`. Pre-authorize only necessary operations. Prove a permitted edit works without interaction and an unapproved action fails closed. Check exit status, structured outcome, usage and the actual diff; exit 0 alone doesn't prove a repair.

| Initial limit, adjustable in preflight only | On exhaustion |
|---|---|
| 10 minutes per build/test job, 15 per Tirion call, 10 per scan wait | Stop the job or reconcile the outstanding scan; mark unresolved work explicitly. |
| One retry for a transient failure, including provider disconnect (Tirion exit 75) | Respect rate-limit backoff within the deadline. No retry on missing authorization, invalid configuration or policy denial. |
| Two patch proposals total per case, 90 minutes per case including retries | Save the best evidence and move on. A timeout is not a bad revision or a green gate. |
| Approved run, provider and per-case spend ceilings | Reserve the worst allowed next call before starting it. Stop paid calls if usage is unknown or the reservation won't fit. Continue independent local work only. |

Test isolation with a harmless canary outside the worker, a denied network attempt, a hanging process and a disallowed diff. Confirm no host data appears in outputs. A failed isolation test blocks launch.

## 12. Omega workflow and patch acceptance

Run one case at a time. Omega schedules each handoff, validates outputs and records the next action. Git selects commits, the test harness classifies evidence and the gate decides quality. Model opinions cannot override those checks.

| Stage | Durable output and next action |
|---|---|
| Investigator | Endpoint results and environment fingerprint → Bisector if reproducible, otherwise Scribe. |
| Bisector | Probe ledger, replay log and candidate/parent evidence → Fixer only on a confirmed boundary, otherwise Scribe. |
| Fixer | Tirion returns a regression test and separate implementation diff against the **known-bad version**, not the introducing commit. Record base and patch hashes → Verifier. |
| Verifier | Test evidence, scan identity and decision → Scribe, or one bounded return to Fixer with specific new failures. |
| Scribe | Finalize a case even on failure or partial results. Update the run report, then let Omega advance the queue. |

**Test the right change.** Record the existing suite baseline at bad. Apply the test alone there and require the expected failure, not a syntax or setup error. Freeze that test. Apply the implementation, rerun the identical test, the independent repro and the existing suite. Require all to pass before certification. Report pre-existing failures separately. If a revision changes the test, repeat the red/green proof. Keep unsuccessful diffs out of the review-ready list.

**Target analysis is not the event gate.** For the first repair case, use a permitted, team-controlled fork or sample with a dedicated SonarQube project. Establish its baseline at the known-bad SHA. Preflight [PR analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/pull-request-analysis) against that base on the actual account. Only a trusted integration may publish a policy-checked diff to that designated review repo, with explicit permission and no privileged workflow executing target code. Never push to the original upstream. If that route isn't available, keep a local diff and mark the scan unavailable; select a supported target for the end-to-end demonstration.

Record project, base, candidate SHA, patch digest, analysis ID, link and gate result. Compare new findings with the baseline. Omega sends actionable test or new quality failures back to Tirion within the attempt budget, then rechecks the changed patch. A stale, missing, timed-out or failed analysis **blocks approval**. Only a matching passing gate plus all tests passing earns `ready_for_review`. Otherwise report `needs_work`, `unverified` or `not_attempted`, with the reason. Human review remains mandatory.

## 13. Recovery contract and acceptance tests

Use Omega's durable workflow pattern (recipe 39) for the queue and handoffs. Keep one authoritative local transactional journal under `agents/state/` for completed work. Omega resumes from that journal; the terminal, dashboard and public log are not checkpoints.

- **Identity:** persist run ID, execution SHA, frozen queue/config, case ID, stage, input digest, attempt, limits consumed, next action and artifact references. A logical step key includes the case, stage, revision, environment, repro, test and patch digests as applicable. A retry is not a new logical result.
- **Commit:** acquire a single-run lock. Record intent before work. Write and checksum artifacts before committing the result, next action and numbered event together. Export sanitized events by sequence number, repairing a partial tail on restart. Don't mark an incomplete operation finished.
- **Resume:** take over only after the old worker is gone. Validate the run fingerprint and artifacts; block on incompatible state instead of silently starting over. Reuse completed results. Recreate disposable checkouts, not the entire investigation. Resume the same run ID with a visible recovery event. Persist deadlines and spend across restarts.

| Interruption point | Required behavior on restart |
|---|---|
| Checkout, install or build | Discard the partial sandbox, restore pinned inputs and restart only the unfinished operation. |
| After a probe, before Git advances | Restore `git bisect log` via `git bisect replay` in a fresh restricted clone. Reconcile saved good/bad/skip decisions with the probe ledger. Apply any missing decision without rerunning a completed test. |
| During Tirion or patch application | Reuse a complete validated diff. Discard partial edits, reconcile session and cost before retrying; if the outcome is unknown, defer rather than double-spend. |
| During external submission or scan | Look up the existing review/analysis by saved identity and candidate SHA. Resume polling. If submission is uncertain, do not blindly create another one. |
| During report publication | Regenerate from committed events into a temporary file and atomically rename it. One report per run, one entry per case. |

**Pass test:** in separate short runs, interrupt a build, stop immediately after a saved probe, and interrupt a pending scan or report. Include one abrupt process kill, not just graceful shutdown. Restart using the documented command. Compare with an uninterrupted reference: same verdict and evidence, no repeated completed probes, duplicate charges, submissions or report rows. Test corrupt state and a concurrent resume too; both must fail safely. Record the genuine mid-job recovery for the video.

## 14. Overnight runbook

**Size by measured time, not case count.** On the actual personal runner, time endpoint checks, builds, probes, retries, repair, tests and analysis. Use representative warm-cache timings and the fastest credible successful path, not timeout ceilings. For each queued case record estimated minutes, observed range, cost ceiling, dependencies and fallback. Discount stages that may be skipped. Keep a reserve of independently useful cases or compatibility checks with a stated reason for each environment.

> Sizing example only: eight probes × two minutes × eight cases = 128 minutes of bisect work. That leaves 232 minutes to reach six hours. At a measured 30 minutes per complete case, 14 serial cases would project seven hours, before allowing for early exits. These figures are not run evidence.

**Go/no-go before leaving the machine:**

- [ ] Project at least **420 minutes** of real serial work plus reserve. If short, add vetted regressions, relevant supported-runtime comparisons or meaningful wider suite checks. Recalculate after preflight. No padding with sleeps, idle scheduling or identical reruns.
- [ ] Record the actual chosen models, numeric spend caps, remaining quota and worst-case calls for both the primary and backup windows. Reserve capacity for the backup. A missing cap, expired login or insufficient budget blocks launch.
- [ ] Confirm power, sleep prevention, disk space, clock sync, dependency cache, network for trusted services, isolated workers and private state storage. Run a short no-prompt smoke test through every stage, including one failure. Verify logs survive terminal closure and contain no credentials.
- [ ] Freeze the execution SHA, manifests and queue. Assign a fresh run ID. Log UTC start, stage transitions, case IDs, retries, skips, costs, active-job progress, terminal outcomes and end time. Keep the workflow independent of the dashboard and terminal.

**During the window:** no replies, manual restarts, edits or queue changes. Omega advances to reserve work automatically on early completion. If all useful work ends, write the actual finish time. If a safety stop requires intervention, stop; the observed window is what counts. Never splice separate attempts together.

**Morning audit:** verify ≥21,600 consecutive seconds without intervention inside the event, consistent timestamps and sequence numbers, substantive work across the interval and no unexplained gaps. Report waits separately; heartbeats alone aren't work. Check a sample of events against artifacts, costs and the report. If short or unverifiable, preserve it as a failed attempt and use a new full run on Dec 22. Never relabel a short run as qualifying. Record the intentional recovery test under a different ID.

## 15. Data contract and morning report

### Interfaces to agree on at kickoff

Use versioned TypeScript types, JSON schemas and labeled fixtures in `contracts/`. The producer owns the shape with its consumers. Keep run and case IDs consistent across handoffs. Pass artifact references, not raw checkout paths or secrets.

| Contract | Producer → consumer | Minimum information |
|---|---|---|
| `RegressionCase` | Aditya → all three | Approved manifest below, including the pinned execution environment and limits. |
| `InvestigationResult` | Aditya → Viren and Prashant | Verdict, endpoints, culprit or candidates, parent evidence, probes, skips with reasons, elapsed time and evidence references. |
| `PatchProposal` | Viren → Prashant | Known-bad base SHA, separate test and implementation artifacts, digests, attempt and any generation failure. |
| `VerificationResult` | Prashant → Viren's runtime and Fixer | Decision from §12, before/after and suite results, scan identity, gate result, actionable feedback and blocking reason. |
| `RunEvent` | Viren's runtime → all three | Ordered, sanitized event below. Workers report progress to the runtime; only the runtime assigns sequence numbers. |
| `MorningReport` | Prashant's Scribe → dashboard and reviewers | Run summary and per-case outcomes below, including cases that never reached the Fixer. |

**Shared executor:** `executeJob(job, context) → ExecutionResult`. Aditya accepts an approved operation, pinned inputs and limits. Viren's context carries identity, deadline, cancellation and progress reporting. Both the investigation and Prashant's verification use the same result: exit or signal, timeout/cancellation, duration and evidence references. Keep job execution separate from deciding whether a regression or fix is proven.

**Contract tests:** each producer validates its outputs; each consumer tests success, missing evidence and failures against the same fixtures. CI checks schema/type agreement and rejects incompatible changes. Replace test doubles at the Dec 20 integration checkpoints. Keep internal handoffs private; only the sanitized event and report exports feed the dashboard.

### File formats and dashboard

**Local first.** Run Next.js on the same machine, bound to localhost. Its server reads only validated public exports from `runs/` and `reports/`. No separate backend service, browser filesystem access, write endpoint or access to `agents/state/`. Use a strict run-ID allowlist and reject traversal and symlinks. For remote viewing, publish a reviewed static snapshot labeled with its timestamp; never call it live.

| v1 file | Required data |
|---|---|
| `cases/<caseId>.json` | `schemaVersion`, `caseId`, repository, good/bad SHAs, runtime, commands as argument arrays, failure signature and limits. No answer key. |
| `runs/<runId>/events.jsonl` | One event per line: `schemaVersion`, `runId`, increasing `seq`, UTC `at`, nullable `caseId`, `stage`, `event`, `attempt`, `status`, safe `summary` and `evidenceRefs`. Include execution SHA on start and elapsed seconds on finish. |
| `reports/<runId>.json` and `.md` | `schemaVersion`, `runId`, start/end, execution SHA, totals, costs, interruptions, case outcomes, checks, evidence links, unresolved risks and next actions. Markdown renders the same data. |

Define v1 schemas, enums and examples in `contracts/` before integration. Use `started`, `completed`, `skipped`, `failed`, `resumed` and `finished` for event types. Validate both producer and consumer in CI. Reject unsupported versions visibly. Keep synthetic fixtures labeled and outside `runs/`. Cover empty, running, recovered, ambiguous, failed and verified states. For a live view, poll every five seconds, deduplicate by `(runId, seq)`, wait for a complete final line and flag gaps or stale data. A missing report is pending, not success.

**Publication policy:** export allowlisted fields only. Keep raw prompts, stdout, environment dumps and private paths out of public files. Scrub secrets and personal data before export, scan again before commit and review linked artifacts and video frames. Render text as untrusted; allow only safe, approved links. Rotate any exposed credential and stop publication until clean.

**Morning report acceptance test:** in under a minute, a reader can identify what broke, what was fixed, what is uncertain and what needs approval. Lead with totals and actions. For each case show the interval, culprit or candidate set, supporting parent/probe results, skips, evidence for and against the conclusion, test before/after, suite and target gate status, diff or reason none exists, time, cost and next action. Include failures and interruptions. Link the event project gate separately. Reconcile counts against the log and check the report works without the dashboard.

## Links

- Hackathon resources: https://www.wemakedevs.org/hackathons/nightshift/resources
- Rules: https://www.wemakedevs.org/hackathons/nightshift/rules
- Tirion docs: https://www.tirioncode.com/docs/
- Connecting a model to Tirion: https://www.tirioncode.com/docs/providers/
- Running Tirion from scripts: https://www.tirioncode.com/docs/automation/
- Omega: https://github.com/future-agi/omega
- Omega cookbook: https://github.com/future-agi/omega/blob/main/examples/cookbook/README.md
- SonarQube Cloud signup: https://www.sonarsource.com/products/sonarqube/cloud/signup-free/
- SonarQube Cloud with GitHub: https://docs.sonarsource.com/sonarqube-cloud/getting-started/github/
- WeMakeDevs Discord (help channels): https://discord.gg/wemakedevs
