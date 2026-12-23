# Running and recording the six-hour unattended run

For a teammate who has to launch, watch, audit and publish the qualifying run. Everything below is taken from the repo's CLI, `README.md`, `docs/PLAN.md` §14 and the readiness notes. Commands are run from the `kab-toota` root.

## 0. What counts

- The event needs **six consecutive hours with no intervention**. Answering a prompt counts as intervention.
- The local audit (`agents/src/evaluation/audit.ts`) is stricter and checks:
  - at least **21,600 seconds** elapsed;
  - no gap between events over **30 minutes**;
  - increasing sequence numbers and timestamps, and a terminal `run` event that matches the report;
  - **no `resumed` event** and zero interruptions;
  - not synthetic;
  - substantive work, and at least one case that completes **all five stages in order** (investigator, bisector, fixer, verifier, scribe).
- **A resumed run is not a qualifying run.** Resuming adds a `resumed` event and the audit flags `interrupted_run`. If something kills the run, keep it as a failed attempt and start a **new run ID** later. Never splice runs.
- Use a **fresh run ID** that has never been used.
- The audit is only a structural check. It does not certify the diagnosis, costs or permissions.
- Never launch from a rehearsal. Reused, supervised or synthetic evidence does not count.

## 1. Go / no-go: is there enough work?

The run ends when the queue is exhausted, so it only lasts six hours if there are six hours of real work. It does not wait out the clock.

- The plan target is **at least 420 minutes of measured primary work plus about 180 reserve minutes**.
- Use measured, warm-cache times of complete, successful runs. Never use sleeps, repeated identical cases or timeout ceilings.
- Measured so far:
  - `overnight-threejs-deep-01`: about 65 min (deep history, Three.js extrude);
  - `mixed-20261221-01`: about 2 h 15 min (six cases);
  - a fresh bisection (identify the culprit, not deep history) takes about 7 minutes for each of the two Three.js cases (Extrude about 409 s, LineSegments about 404 s), measured Dec 21;
  - the other cases take seconds to a few minutes.
- **The current six-case queue projects to only about 2 to 2.5 hours.** Do not launch it as the six-hour run. First add more heavy cases (long builds or suites, or deep history with a second heavy regression). Case admission rules are in `cases/README.md`. Re-time after each addition.
- Decision rule: if the projected primary work is under 420 minutes, don't start. A later start is better than a short attempt. Dec 22 is the backup window.

## 2. Prerequisites on the runner

Do these before launch. None of them start the run.

1. **Machine.** Mac on power, sleep disabled for the whole window, enough free disk (check `df -h`), clock synced, Docker Desktop running, nothing else heavy running (it distorts timings).
2. **Code.** Fresh clone of `main`, then `npm ci` and `npm run check`. Run `check` on an idle machine: under memory pressure a couple of tests can fail from load. Record the commit with `git rev-parse HEAD`. This is the **execution SHA**. Freeze it: no commits to the runner's checkout during the run.
3. **Docker.** The target containers need the pinned image and a working socket. The scanner image `sonarsource/sonar-scanner-cli` (pinned by digest) must already be pulled. Run in a normal terminal, not inside a restricted sandbox. Docker socket access is refused in some sandboxes.
4. **Case mirrors.** Each queued case needs a **full bare mirror** at `agents/state/mirrors/<caseId>.git` (`git clone --bare <repository> agents/state/mirrors/<caseId>.git`, see `cases/README.md`). Mirrors contain later history and fixes, so they stay on the controller only.
5. **Dependencies.** Prefetch once per case; this is the only step that uses the network:
   `node dist/agents/src/investigator/main.js prefetch <caseId> --run <prefetchRunId>`
6. **Model.** Choose one profile and check it: `tirion auth status claude-plan` (reference route: `claude-plan` with `claude-sonnet-5-5`). Confirm remaining quota and keep capacity for a backup attempt. `--budget` is local bookkeeping, **not** a provider cap. Unknown usage is booked at 250,000 micro-dollars ($0.25) per call and marked `usage_unresolved`.
7. **Sonar for the target.** Put `SONAR_TOKEN` in the environment or the git-ignored root `.env`. Do not print it. Only the separate Mustache target project (`khatri-viren_kab-toota-mustache`, organization `khatri-viren`) may be scanned. The product project is refused. Its New Code setting must be "Previous version".
8. **Reviewed repair config.** A repaired case needs `cases/<caseId>/repair.json`. Only cases named by `--approve-source` get a model call. The rest are investigated and reported without one.
9. **Recovery drill done separately.** A separate run ID must already show stop and resume without duplicated work (the existing example is `overnight-live-recovery-01`). Do not mix it with the qualifying run.

Final pre-launch check: Docker works, mirrors and prefetch caches present, token available, `git status` clean, queue and reserve agreed, a failed case reaches the report without a prompt.

## 3. Launch

Pick the run ID, e.g. `qualifying-20261221-01`. It must be new. The command below is a **template**. Adjust the queue and reserve to what you actually qualified, and keep deep history only for the cases that should get it.

```sh
caffeinate -dimsu nohup npm start -- live qualifying-20261221-01 \
  mustache-indented-partial-lambda \
  threejs-linesegment-raycast-index \
  threejs-extrude-missing-caps \
  js-yaml-load-leading-blank-lines \
  underscore-shuffle-string \
  luxon-duration-minus \
  --reserve <reserve-case-ids> \
  --target-minutes 420 \
  --history-mode deep --history-case threejs-linesegment-raycast-index --history-case threejs-extrude-missing-caps \
  --history-max-revisions 120 --history-budget-minutes 65 \
  --repair --profile claude-plan --model claude-sonnet-5-5 --budget 500000 \
  --approve-source mustache-indented-partial-lambda \
  --sonar-case mustache-indented-partial-lambda \
  --sonar-project khatri-viren_kab-toota-mustache --sonar-organization khatri-viren \
  > ~/qualifying-20261221-01.out 2>&1 &
echo $! > ~/qualifying-20261221-01.pid
```

Notes on the flags:

- Cases listed first are the **primary queue** and always run first, serially. `--reserve` cases start only while below the `--target-minutes` window, and a selected reserve case may finish after it. The target is a selection window, not a hard deadline.
- Each case has a 90-minute deadline. Deep history is capped at 120 distinct revisions and 65 minutes per case by default.
- `caffeinate` keeps the Mac awake, and `nohup` plus the redirect keeps it alive after the terminal closes. The real record is the journal and event file below, not the `.out` file.
- Note the **UTC start time** and the PID. After that, **do not touch it**: no prompts, no restarts, no queue edits, no code changes.

## 4. While it runs

Watching is fine. Interfering is not. Read-only checks only:

```sh
tail -n 5 agents/state/live/qualifying-20261221-01/events.jsonl   # new events keep arriving
ps -p "$(cat ~/qualifying-20261221-01.pid)"                       # still alive
```

- A healthy run keeps adding events at least every 30 minutes. A gap over 30 minutes fails the audit even if the process is alive.
- Heartbeats alone aren't work.
- Do not delete `agents/state/`, edit `journal.json`, or start a second process on the same ID (there is a single-writer lock).
- A provider usage or rate-limit response stops further repair calls for the run. Queued cases still finish and are reported as such.
- If it dies: **leave the state alone**, keep the files as a failed attempt, and start a fresh run ID in the backup window. Resume is for the separate recovery demo only. When resuming that one, the flags must be exactly the same plus `--resume`.
- To stop deliberately, send SIGINT or SIGTERM and wait for the process to exit. That also ends the attempt.

## 5. After it finishes

Run these in order. Keep the original files as they are.

1. **Confirm it ended on its own** (terminal `run` event) and note the UTC end time and the elapsed time.
2. **Audit:**
   `npm start -- audit qualifying-20261221-01`
   Look for `eligibleForHumanReview: true` and an empty reasons list. A reason such as `run_too_short`, `timestamp_gap`, `interrupted_run` or `missing_repair_stages` means this attempt does not qualify. Report it truthfully and plan the backup run.
3. **Read the report:** `agents/state/live/qualifying-20261221-01/reports/qualifying-20261221-01.md` (and `.json`). Check that totals match the event log and that failures, skips, unresolved cost and uncertainty are visible. Cost is reported as unknown where it was only estimated.
4. **Spot-check** a sample of events against artifacts, costs and the report.
5. **Score blind** only after freezing predictions:
   ```sh
   node dist/agents/src/evaluation/main.js freeze qualifying-20261221-01 predictions.json
   node dist/agents/src/evaluation/main.js score predictions.json <answerKey>
   ```
   Aditya holds the private answer key. Don't open it before the freeze.

## 6. Recording and publishing the evidence

Private state (`agents/state/`) is git-ignored and stays local. Only reviewed, sanitized exports go into Git, under `runs/<runId>/`, as was done for the earlier runs.

1. Create `runs/qualifying-20261221-01/` with `events.jsonl`, `qualifying-20261221-01.json` and `qualifying-20261221-01.md`, copied from `agents/state/live/<runId>/` and `.../reports/`.
2. **Redact** the culprit and parent commit IDs (full and abbreviated) for every case except `mustache-indented-partial-lambda`, whose commits are already public. Use `<redacted-culprit>` and `<redacted-parent>`, as in the existing exports. Don't publish the journal, investigation folders, prompts, raw output or sandbox evidence.
3. **Scan** the copies for tokens, home-directory paths, private labels and leftover commit prefixes.
4. `.gitignore` ignores `/runs/*`. Add `!/runs/qualifying-20261221-01/` next to the existing exceptions.
5. Commit with a terse message, push to `main`, then open the files from a signed-out browser to confirm they're readable.
6. Record the **recovery run separately under its own ID**. Link it as recovery evidence. It does not count toward the six hours.

## 7. Submission checklist (deadline Dec 23, 23:59 IST; aim for 18:00)

- [ ] Public repo URL; a fresh clone builds from the README (license, setup, roles, cases, cost limits, other AI tools, limitations, start/stop/resume/results commands).
- [ ] SonarQube Cloud project link where the **unchanged event gate passes on the exact submitted `main` SHA**. Recheck it after the last push, including these evidence commits. The Mustache target scan is not the event gate.
- [ ] Link to the reviewed `runs/<runId>/` log of at least 6 consecutive unattended hours, with its report, run ID, execution SHA, timestamps and elapsed time. If no run qualifies, say so rather than relabel a shorter one.
- [ ] Separate recovery evidence under its own ID.
- [ ] Demo video of 3 minutes or less: Tirion building the project, Omega agents working with overnight timestamps, genuine interruption and resume, patch with red/green test and gate results, the report and the human decision. Label cuts and different runs. Open it signed out and confirm playback.
- [ ] Feedback form for Tirion and Omega submitted, and the submission receipt saved.
- [ ] Optional social prize: posts on both X and LinkedIn tagging Sonar, Future AGI and WeMakeDevs.

## 8. Don'ts

- Don't start the run without the go/no-go in section 1.
- Don't commit credentials, `agents/state/`, `.env`, unredacted run files or answer keys.
- Don't scan the product project as a target, or upload any repo you haven't been authorized to use.
- Don't run target code on the host, and don't expose a mirror to an agent.
- Don't resume and count it, don't rerun a case to pad time, and don't edit logs.

## Open items as of Dec 21 (late)

**Update, Dec 23:** [`qualifying-20261223-02`](../runs/qualifying-20261223-02/README.md) ran for 7 h 5 min and passed the audit. The items below are kept as they stood on Dec 21.

- No qualifying six-hour run exists yet. The longest local runs are about 65 minutes and about 2 h 15 min.
- Four cases are privately qualified as eligible by the offline qualifier: Mustache, Luxon, Three.js Extrude and Three.js LineSegments. Extrude and LineSegments were requalified Dec 21 from fresh runs, not from backups. An earlier Extrude attempt ended `flaky` on a one-off build timeout, and an earlier LineSegments attempt ended `untestable`; neither recurred on the retry. Private evidence stays under ignored `agents/state/qualification/`.
- Still screened only, with no private evidence: js-yaml and the two Underscore cases. Held: TypeScript #59594 (the executor rejects the PAX headers its long file names need) and ESLint-307 (full suite fails and no measured runtime).
- Qualifying more of the same does not close the gap. The projection is still roughly 2 to 2.5 hours against the 420-minute target, so the queue needs more measured heavy work. The leads (SVG shape count, Box3 projection, FBX rotation, two Prettier cases, Babel) still lack case files and endpoints.
- Signed-out link checks, the feedback submission and the receipt are still unconfirmed.
