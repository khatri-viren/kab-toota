# Project status: what's done, what's left

**As of 22 December 2026**, `main` at `8fb2537`. The submission deadline is 23 December, 23:59 IST; the team's own target is 18:00 IST.

## Summary

The five-agent pipeline works, and one real bug has gone all the way from diagnosis to a verified patch. The project can't qualify yet, for two reasons:

1. **There is no six-hour unattended run.** The longest is 2 h 15 min, and the current queue doesn't hold six hours of work.
2. **The SonarQube quality gate is failing on `main`**, now only on test coverage. The new website tests should fix that once they are merged.

The demo video is also outstanding.

## Done

| Area | State | Evidence |
|---|---|---|
| Five agents on Omega (Investigator, Bisector, Fixer, Verifier, Scribe) | Working | [`overnight-mustache-repair-04`](../runs/overnight-mustache-repair-04/overnight-mustache-repair-04.md) |
| Real repair, end to end | One case (Mustache) reached `ready_for_review`, including its own Sonar scan | Same run, about 3 min |
| Diagnosis on real bugs | All six queued cases identified in one run, with no interruptions | [`mixed-20261221-01`](../runs/mixed-20261221-01/mixed-20261221-01.md), 2 h 15 min |
| Deep history search | Working on the Three.js extrude case | [`overnight-threejs-deep-01`](../runs/overnight-threejs-deep-01/overnight-threejs-deep-01.md), 65 min |
| Stop and resume | Shown once on a short, diagnosis-only run | [`overnight-live-recovery-01`](../runs/overnight-live-recovery-01/overnight-live-recovery-01.md), 18 s, one interruption |
| Regression cases | Seven in the repo (six primary, one reserve); four fully qualified | [`cases/README.md`](../cases/README.md), [`SIX-HOUR-RUN.md`](SIX-HOUR-RUN.md) |
| Code health | Typecheck, lint, tests and build pass: 736 tests passed, 13 skipped | `npm run check` on a clean clone of `f2a9fdd`; the CI `checks` job on `5bf451d` |
| Landing page | Committed and pushed; typechecks and builds | `5bf451d` |
| SonarQube reliability | All 12 issues fixed; rating is back to A | [PR #5](https://github.com/khatri-viren/kab-toota/pull/5), scan of `8fb2537` |
| Public repo and licence | Public on GitHub, Apache 2.0 | GitHub, 22 December |

## Left

### Must do to qualify

- [ ] **Get enough work for a six-hour run.** The queue projects to about 2 to 2.5 hours, against a target of 7 hours (420 minutes) plus 3 hours in reserve. It needs more heavy, qualified cases.
- [ ] **Run six hours unattended**, then audit and publish the log. A resumed run doesn't count. To finish by 18:00 IST on the 23rd, a seven-hour run must start by 11:00 IST that day. Steps are in [`SIX-HOUR-RUN.md`](SIX-HOUR-RUN.md).
- [ ] **Fix the gate: coverage.** Coverage on new code is 72.7% and the gate needs 80%, because the site had no tests. The tests now in `web/tests/` should bring it to about 92%. That is an estimate from the local coverage report and SonarQube's own line counts, so confirm it on `main` after they are merged.
- [ ] **Record the demo video**, three minutes or less.
- [ ] **Submit**: the Tirion and Omega feedback form, signed-out link checks and the submission receipt. The docs list all three as unconfirmed.
- [ ] **Recheck the gate on the final `main` commit** after the last push.

### Website

The landing page is on `main`. It wasn't opened in a browser as part of this status check.

- [ ] **Update the content.** It lists three cases, but there are now seven. Its FAQ says connecting to the overnight pipeline is still to do, but that is done.
- [ ] **Update `web/README.md`**, which still calls the workspace a placeholder.
- [ ] **Optional:** the planned dashboard and report viewer. Only the landing page exists, and the plan allows cutting the rest.

### Useful, not blocking

- [ ] Qualify js-yaml and the two Underscore cases, which are only screened so far.
- [ ] Get a second case to `ready_for_review`; only Mustache has a verified repair with a target scan.
- [ ] Fix the note in `AGENTS.md` that says to keep the repo private; it is already public.
- [ ] Post on X and LinkedIn for the optional social prize.

## Suggested order

1. Add and time heavier cases now, since the six-hour run has the least slack.
2. Merge the website tests and confirm the gate passes on `main` before freezing the code for the run.
3. Start the run once at least 420 minutes of work is measured.
4. While it runs, update the website content and make the video on another machine, leaving the runner's checkout alone.
5. Audit and publish the run, recheck the gate and submit.

If no run reaches six hours, say so in the submission. Don't relabel a shorter one.

## Prashant's machine

There is no `agents/state/` folder, so the case mirrors and private evidence aren't here. This checkout can't start the six-hour run without that setup.

## Not checked

The 13 skipped tests include the Docker isolation tests, which only run with `KAB_DOCKER=1`. Live runs weren't repeated; their results come from the published reports. Team registration and the video's progress can't be seen from the repo.
