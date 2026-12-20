# Rehearsal runs (not the qualifying run)

These are short, **supervised** test runs from 20 December 2026 (UTC timestamps below). They are **not** the unattended six-hour run that rule 06 asks for, and none of them counts toward it. Each one needed a person along the way: Docker and network approvals, a ChatGPT sign-in, and a SonarCloud token. They are kept here, failures included, as evidence of how the pipeline was tested before the overnight run. The qualifying run and the separate pull-the-plug recovery run are published under their own IDs.

All five use the reviewed case [`mustache-indented-partial-lambda`](../../cases/mustache-indented-partial-lambda.json) (janl/mustache.js, MIT): a function section inside an indented partial receives the wrong text. Every run used the real investigator and bisector on a local mirror, with target code only inside the isolated Docker sandbox. Each run's bisection identified culprit `cadf5714` with parent `1a244cbb`.

Each folder holds the run's `events.jsonl` and its Morning Report (`<runId>.json` and `.md`), copied unchanged from local run state. The private journal, which holds the diffs and the model's text, is not published. The scripts that drove each run are in [`scripts/`](scripts/). They call the built `dist/` code from the `kab-toota` root.

| Run ID | Code version | Started (UTC) | Elapsed | What it tested | Outcome |
|---|---|---|---|---|---|
| [`mustache-repair-rehearsal-1`](mustache-repair-rehearsal-1/) | `9cdda0c` | 05:12:53 | 7.5 s | Docker verification of a **hand-written** fix. No model. | `not_attempted`, `invalid_repair_input`. The approved test file (`test/partial-test.js`) has no final newline, which the Fixer refuses. |
| [`mustache-repair-rehearsal-2`](mustache-repair-rehearsal-2/) | `9cdda0c` **plus the uncommitted change later committed as `a8861b3`** (approved test file switched to `test/render-test.js`) | 05:16:26 | 12.3 s | Same hand-written fix. No model, no scanner. | All five checks as expected (`before` fails, the rest pass). `unverified`: no target scan. |
| [`mustache-model-repair-1`](mustache-model-repair-1/) | `fcf094f`, with the script raising the model's output limit from 2,048 to 12,288 tokens for this run only | 05:39:26 | 71 s | One real repair by ChatGPT `gpt-6-luna` through headless Tirion, $2 cap. | The proposal rewrote `mustache.js` (718 lines to 93) and tested a different bug: `needs_work`. No second call, because the first call's charge could not be confirmed (`usage_unresolved`). Reported cost: unknown. |
| [`mustache-model-repair-2`](mustache-model-repair-2/) | `1ac808a` | 05:56:19 | 36.5 s | One real `gpt-6-luna` repair after three fixes: symptom and culprit context, `{find, replace}` edits, and a marked $0.25 estimate per unconfirmed call. | One-line fix identical to upstream's, plus a new regression test. All five checks as expected. `unverified`: no target scan. Ledger: one call at 250,000 µ$, marked `estimated`. Reported cost: unknown. |
| [`mustache-scan-2`](mustache-scan-2/) | `1ac808a` | 06:15:35 | 86.6 s | The **same patch as `mustache-model-repair-2`, replayed** from that run's journal (driver `replay-model-repair-2`, **no model call**), then a real SonarCloud scan in the separate target project `khatri-viren_kab-toota-mustache`. | `ready_for_review`. All five checks as expected, and the target gate ("Sonar way") passed for candidate `cc1bbc75` in analysis `6aaed148-7c6f-4598-a7c5-ddc2e3aa28de`. |

## Notes on `mustache-scan-2`

- The scanner uploader lives in [`scripts/scan-run.mjs`](scripts/scan-run.mjs), not yet in `agents/src`. It runs the pinned `sonarsource/sonar-scanner-cli` image and reads the token from a private file outside the repository.
- [`sonar/baseline.json`](mustache-scan-2/sonar/baseline.json) is the scan of the unpatched `bad` commit (gate `NONE`, the project's first analysis), so the candidate's new code is just the patch. That baseline was uploaded by an earlier attempt, `mustache-scan-1`, which then crashed before its run started: the scanner wrote its task report outside the mounted folder. `mustache-scan-1` produced no run log. [`sonar/candidate-receipt.json`](mustache-scan-2/sonar/candidate-receipt.json) binds the candidate's analysis task to the exact base, candidate commit and patch digest.
- New-code coverage was 0% against an 80% threshold and still counted as passing, because SonarCloud does not apply coverage to very small changes. These scans send no coverage data.

## Scripts

| Script | Used by |
|---|---|
| [`repair-rehearsal.mjs`](scripts/repair-rehearsal.mjs) | `mustache-repair-rehearsal-2`. `mustache-repair-rehearsal-1` used the same script with `TEST = "test/partial-test.js"`. |
| [`model-repair-1.mjs`](scripts/model-repair-1.mjs) | `mustache-model-repair-1` |
| [`model-repair-2.mjs`](scripts/model-repair-2.mjs) | `mustache-model-repair-2` |
| [`scan-run.mjs`](scripts/scan-run.mjs) | `mustache-scan-2`, started with `KAB_BASELINE_TASK=AaKSFtFyWjjalCENHytN` to reuse the baseline above |
