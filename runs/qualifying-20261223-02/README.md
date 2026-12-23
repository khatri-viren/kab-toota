# Six-hour unattended run: `qualifying-20261223-02`

The agents worked on their own for **7 h 5 min** on 23 December 2026, from 12:15 to 19:21 IST. Nobody stopped, resumed or changed the run.

| | |
|---|---|
| Started (UTC) | `2026-12-23T06:45:48.288Z` |
| Ended (UTC) | `2026-12-23T13:51:07.859Z` |
| Elapsed | 25,519.571 s |
| Code version | `f343caf17921358229c8b9ca8aace36ffe029bbe` |
| Interruptions | 0 |
| Events | 4,958, never more than 15.3 s apart |
| Cases | 14, each with an identified breaking commit |
| Project audit | Passed with no reasons against it ([`audit.json`](audit.json)) |

## Files

- [`events.jsonl`](events.jsonl): the timestamped log, one event per line
- [`qualifying-20261223-02.md`](qualifying-20261223-02.md): the morning report
- [`qualifying-20261223-02.json`](qualifying-20261223-02.json): the same report as data
- [`audit.json`](audit.json): the project's six-hour check, run on the original files

## What the run did

- **Mustache** went through all five agents. Tirion proposed a fix with a regression test. The test failed before the fix and passed after it, and the independent repro and the existing test suite passed.
- **Thirteen three.js cases** went through the Investigator, Bisector and Scribe. After finding the breaking commit, the Bisector tested more of the history, up to 120 commits per case.

## Limits

- No fix is marked `ready_for_review`. The Mustache fix is `unverified` because this run had no SonarQube scan of the target. A separate run, [`overnight-mustache-repair-04`](../overnight-mustache-repair-04/overnight-mustache-repair-04.md), includes that scan.
- The model cost is unknown. The run made one model call, booked at an estimated $0.25.
- Eleven of the three.js cases were added on the day of the run. They passed the project's screening but not its full private qualification.
- The results haven't been scored against a private answer key.

## What was removed

The breaking commit and its parent are replaced with `<redacted-culprit>` and `<redacted-parent>` in every case except Mustache, whose commits are already public. Where a different case happened to test one of those commits, it shows as `<redacted-commit>`. Nothing else was changed.

The audit command expects full commit IDs, so it rejects these redacted copies with `invalid_report`. That is why its original result is included.
