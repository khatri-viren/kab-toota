# Kab Toota? — When did this break?

Given a repository, a known-good commit, a known-bad commit and a reproducible failure, Kab Toota aims to find the change that introduced the regression. If the evidence is inconclusive, the morning report should show which commits are still candidates and why.

**Status:** Planning and repository setup for [Night Shift 2026](https://www.wemakedevs.org/hackathons/nightshift). There is no runnable agent or dashboard yet. See the [team plan](PLAN.md) for ownership, milestones, interfaces and acceptance tests.

## Planned investigation

1. **Investigator** checks that the same repro passes at the good commit and fails for the expected reason at the bad one.
2. **Bisector** uses Git to narrow the range, recording untestable revisions separately from failures.
3. **Fixer** asks Tirion for a regression test and a patch against the affected version.
4. **Verifier** checks that the test fails before the fix and passes afterward, then checks the existing suite and SonarQube results.
5. **Scribe** reports the evidence, unresolved issues and next review decision. No automatic merges.

The team is building with Tirion. The planned runtime is Omega, with a Next.js report viewer.

## License

[Apache License 2.0](LICENSE)
