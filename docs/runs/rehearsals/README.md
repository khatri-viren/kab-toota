# Rehearsal runs (not the qualifying run)

These are supervised/rehearsal test runs from 20 December 2026 (UTC timestamps below). They are **not** the unattended six-hour qualifying run and none counts toward it. They are kept here, failures included, as evidence of pipeline testing; demo/rehearsal activity is not submission evidence. The qualifying run and the separate pull-the-plug recovery run are published under their own IDs.

The runs exercise different cases and stages of the pipeline: two short Mustache diagnosis/repair attempts, then multi-case smoke and rehearsal runs covering js-yaml, Mustache, Underscore, Three.js and Luxon. The previously published `mustache-indented-partial-lambda` case remains unchanged; its culprit and parent are already public. For other cases in the newly published copies, the bisector's culprit and parent commit IDs (including abbreviated prefixes) are replaced with `<redacted-culprit>` and `<redacted-parent>`. Good/bad endpoints remain as published in `cases/*.json`. Events and Morning Reports are otherwise copied unchanged from local state, except for these specified identifier redactions. Private journals, diffs, patches, model text/prompts and sandbox evidence bodies are not published.

Each complete run folder under `runs/rehearsals/` holds `events.jsonl` and the JSON Morning Report (`<runId>.json`). Its Markdown companion is under `docs/runs/rehearsals/<run-folder>/<runId>.md`. Run `rehearsal21-02` has an event stream but no Morning Report, so it is not published as an incomplete folder; it is not described as a startup failure. The scripts that drove the previously published runs are in [`scripts/`](../../../runs/rehearsals/scripts/). They call the built `dist/` code from the `kab-toota` root.

| Run ID | Code version | Started (UTC) | Elapsed | What it tested | Outcome |
|---|---|---:|---:|---|---|
| [`mustache-repair-rehearsal-1`](mustache-repair-rehearsal-1/) | `9cdda0c` | 05:12:53 | 7.5 s | Docker verification of a **hand-written** fix. No model. | `not_attempted`, `invalid_repair_input`. The approved test file (`test/partial-test.js`) has no final newline, which the Fixer refuses. |
| [`mustache-repair-rehearsal-2`](mustache-repair-rehearsal-2/) | `9cdda0c` **plus the uncommitted change later committed as `a8861b3`** (approved test file switched to `test/render-test.js`) | 05:16:26 | 12.3 s | Same hand-written fix. No model, no scanner. | All five checks as expected (`before` fails, the rest pass). `unverified`: no target scan. |
| [`mustache-model-repair-1`](mustache-model-repair-1/) | `fcf094f`, with the script raising the model's output limit from 2,048 to 12,288 units for this run only | 05:39:26 | 71 s | One real repair by ChatGPT `gpt-6-luna` through headless Tirion, $2 cap. | The proposal rewrote `mustache.js` (718 lines to 93) and tested a different bug: `needs_work`. No second call, because the first call's charge could not be confirmed (`usage_unresolved`). Reported cost: unknown. |
| [`mustache-model-repair-2`](mustache-model-repair-2/) | `1ac808a` | 05:56:19 | 36.5 s | One real `gpt-6-luna` repair after three fixes: symptom and culprit context, `{find, replace}` edits, and a marked $0.25 estimate per unconfirmed call. | One-line fix identical to upstream's, plus a new regression test. All five checks as expected. `unverified`: no target scan. Ledger: one call at 250,000 µ$, marked `estimated`. Reported cost: unknown. |
| [`mustache-scan-2`](mustache-scan-2/) | `1ac808a` | 06:15:35 | 86.6 s | The **same patch as `mustache-model-repair-2`, replayed** from that run's journal (driver `replay-model-repair-2`, **no model call**), then a real SonarCloud scan in the separate target project `khatri-viren_kab-toota-mustache`. | `ready_for_review`. All five checks as expected, and the target gate passed for candidate `cc1bbc75`. |
| [`time21-mustache-01`](time21-mustache-01/) | `7dc123f` | 15:46:28 | 32.7 s | One supervised Mustache diagnosis and repair attempt. | Identified; repair `needs_work`; retry blocked by budget ledger (`usage_unresolved`). |
| [`time21-mustache-02`](time21-mustache-02/) | `b366034` | 16:26:37 | 50.4 s | One supervised Mustache run with two real calls. | Identified; `invalid_proposal` (also `usage_unresolved`). |
| [`smoke21-01`](smoke21-01/) | `b366034` | 16:38:34 | 12m46s | Five cases: js-yaml, Mustache, Underscore shuffle, Three.js and Luxon. | All five identified; Mustache made two proposals, both `needs_work`; other repair attempts were not completed. |
| [`rehearsal21-03`](rehearsal21-03/) | `9d61fc1` | 17:16:54 | 6m33s | Six cases, adding Underscore empty-count reserve. | Three.js flaky; three repair attempts stopped as `invalid_repair_input`. |
| [`rehearsal21-04`](rehearsal21-04/) | `3853e94` | 17:38:44 | 22m22s | Six-case run with proposals across five cases. | All five cases identified; all 10 proposals failed red because the Fixer was not given the failure signature. |
| [`rehearsal21-05`](rehearsal21-05/) | `7e1865a` | 18:17:06 | 14m36s | Six cases; repair and checks across js-yaml, Mustache, Underscore, Three.js and Luxon. Four calls; estimated cost $1.00. | js-yaml, Mustache, Underscore and Three.js red matched; green/repro/suite passed; outcome `unverified` (no Sonar scan). Luxon was flaky. |

All six newly published runs have the `run_too_short` audit outcome. None is the qualifying unattended run.

## Notes on `mustache-scan-2`

- The scanner uploader lives in [`scripts/scan-run.mjs`](scripts/scan-run.mjs), not yet in `agents/src`. It runs the pinned `sonarsource/sonar-scanner-cli` image and reads the private authentication value from a file outside the repository.
- [`sonar/baseline.json`](mustache-scan-2/sonar/baseline.json) is the scan of the unpatched `bad` commit (gate `NONE`, the project's first analysis), so the candidate's new code is just the patch. That baseline was uploaded by an earlier attempt, `mustache-scan-1`, which then crashed before its run started: the scanner wrote its task report outside the mounted folder. `mustache-scan-1` produced no run log. [`sonar/candidate-receipt.json`](mustache-scan-2/sonar/candidate-receipt.json) binds the candidate's analysis task to the exact base, candidate commit and patch digest.
- New-code coverage was 0% against an 80% threshold and still counted as passing, because SonarCloud does not apply coverage to very small changes. These scans send no coverage data.

## Scripts

| Script | Used by |
|---|---|
| [`repair-rehearsal.mjs`](scripts/repair-rehearsal.mjs) | `mustache-repair-rehearsal-2`. `mustache-repair-rehearsal-1` used the same script with `TEST = "test/partial-test.js"`. |
| [`model-repair-1.mjs`](scripts/model-repair-1.mjs) | `mustache-model-repair-1` |
| [`model-repair-2.mjs`](scripts/model-repair-2.mjs) | `mustache-model-repair-2` |
| [`scan-run.mjs`](scripts/scan-run.mjs) | `mustache-scan-2`, started with `KAB_BASELINE_TASK=AaKSFtFyWjjalCENHytN` to reuse the baseline above |
