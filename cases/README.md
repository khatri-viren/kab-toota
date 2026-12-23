# Regression cases

Each case is a real, publicly documented bug in an open source JavaScript project. `<caseId>.json` is the manifest. `<caseId>/` is mounted read-only at `/case` and holds the external repro and the pinned test dependencies.

The answer key is kept privately, outside this directory and outside Git. Do not add introducing commits, fixes, upstream issue links or hints about them here, in repro comments or in commit messages.

## Prepare

Clone a full bare mirror of each case's `repository` (no `--depth`):

```sh
git clone --bare <repository> agents/state/mirrors/<caseId>.git
```

Mirrors contain later upstream history, including fixes. Never expose one to an agent; supply only the isolated history ending at `bad`.

After `npm run build`, download the locked suite dependencies once. This is the only step that runs with network access:

```sh
node dist/agents/src/investigator/main.js prefetch <caseId> --run <runId>
```

## Cases

Interval size is the number of first-parent commits in `good..bad`. An admissible case needs at least 4 commits in that interval.

| Case                               | Symptom                                                                        | Repository           | License | Interval                                           |
| ---------------------------------- | ------------------------------------------------------------------------------ | -------------------- | ------- | -------------------------------------------------- |
| `js-yaml-load-leading-blank-lines` | `load()` drops blank lines at the start of a literal block scalar              | nodeca/js-yaml       | MIT     | 25                                                 |
| `mustache-indented-partial-lambda` | A function section in an indented partial receives the wrong text              | janl/mustache.js     | MIT     | 19                                                 |
| `underscore-shuffle-string`        | `_.shuffle()` returns a string unchanged                                       | jashkenas/underscore | MIT     | 203                                                |
| `underscore-empty-count-reserve`   | `_.first([], n)` and `_.last([], n)` return `undefined` with an explicit count | jashkenas/underscore | MIT     | 203 (**reserve only; shares the shuffle bracket**) |
| `threejs-extrude-missing-caps`     | Extruded rounded shapes have no top and bottom cap triangles                   | mrdoob/three.js      | MIT     | 151                                                |
| `threejs-linesegment-raycast-index` | Raycasting a `LineSegments` object reports the wrong segment index             | mrdoob/three.js      | MIT     | 142                                                |
| `luxon-duration-minus`             | Subtracting an elapsed duration from a warranty returns the wrong remainder    | moment/luxon         | MIT     | 17                                                 |
| `threejs-cone-missing-sides`       | A cone with several height segments loses part of its side                     | mrdoob/three.js      | MIT     | 180                                                |
| `threejs-set-from-points-shrink`   | Calling `setFromPoints()` again with fewer points throws                       | mrdoob/three.js      | MIT     | 205                                                |
| `threejs-batched-mesh-json`        | Converting a `BatchedMesh` to JSON throws                                      | mrdoob/three.js      | MIT     | 344                                                |
| `threejs-shape-path-overlap`       | One of two overlapping outlines disappears when a path becomes shapes          | mrdoob/three.js      | MIT     | 386                                                |
| `threejs-image-bitmap-cache`       | The second of two simultaneous requests for an image gets `undefined`          | mrdoob/three.js      | MIT     | 266                                                |
| `threejs-merge-vertices-morph`     | `mergeVertices()` throws for geometry with morph targets                       | mrdoob/three.js      | MIT     | 195                                                |
| `threejs-merge-vertices-normalized` | `mergeVertices()` turns normalized byte colours almost black                  | mrdoob/three.js      | MIT     | 153                                                |
| `threejs-volume-slice-reset`       | A new volume slice reports a size of zero                                      | mrdoob/three.js      | MIT     | 263                                                |
| `threejs-ply-crlf-header`          | Binary PLY files with Windows line endings in the header are misread           | mrdoob/three.js      | MIT     | 268                                                |
| `threejs-fbx-vertex-colors`        | FBX models lose their vertex colours                                           | mrdoob/three.js      | MIT     | 109                                                |
| `threejs-fbx-single-axis-rotation` | FBX files that animate rotation on one axis fail to load                       | mrdoob/three.js      | MIT     | 266                                                |
| `threejs-edges-extra-line`         | The outline of a flat disc gains lines through its middle                      | mrdoob/three.js      | MIT     | 119                                                |

Measured on Dec 19–21, 2026 with Docker Desktop on an 8 GB Mac. The LineSegments row is from a fresh qualification run on Dec 21; the other rows are earlier measurements. Times cover investigation only, not repair, suites or analysis. Use them with `projectTiming` in `agents/src/evaluation/timing.ts` to size a queue.

| Case                               | Sandboxed repro runs | Investigation time |
| ---------------------------------- | -------------------- | ------------------ |
| `js-yaml-load-leading-blank-lines` | 13                   | 19.1 s             |
| `mustache-indented-partial-lambda` | 12                   | 15.5 s             |
| `underscore-shuffle-string`        | 16                   | 19.4 s             |
| `threejs-extrude-missing-caps`     | 17                   | 411.7 s            |
| `threejs-linesegment-raycast-index` | 15                  | 404.0 s            |
| `luxon-duration-minus`             | not recorded         | 140.1 s            |

Why each is admissible:

- **All cases:** the project itself treated the behaviour as a bug. Both endpoints are release commits, and `good` is on the first-parent line of `bad`. The repro needs no packages beyond the target's own locked dependencies.
- **`js-yaml-load-leading-blank-lines`:** the YAML specification makes these lines part of the value.
- **`mustache-indented-partial-lambda`:** indenting a partial's tag must not change which text its function sections receive.
- **`underscore-shuffle-string`:** the documented result is a shuffled array. The interval is longer than the usual 15-60 commits. The repro shuffles 26 characters five times, so a chance match is negligible.
- **`underscore-empty-count-reserve` (reserve only):** on an empty array with an explicit count, `_.first()` and `_.last()` should return `[]`. It shares the exact 1.8.3-to-1.9.0 bracket with `underscore-shuffle-string`, so it is a reserve, not a distinct investigation-time contribution.
- **`threejs-extrude-missing-caps`:** a rounded 2D shape extruded without beveling must include triangles at both end planes; the CPU-only repro inspects geometry indices and triangle coverage. The issue was acknowledged as a bug by the project maintainers.
- **`threejs-linesegment-raycast-index`:** a ray hitting the second disjoint segment must report that segment's index, not its vertex offset. The case package pins the upstream unit-test dependencies; see its public [`QUALIFICATION.txt`](threejs-linesegment-raycast-index/QUALIFICATION.txt) for the current qualification status.
- **`luxon-duration-minus`:** the documented regression is exercised by Luxon's Duration and DateTime-diff suites, with `TZ=America/New_York` set explicitly for the legacy tests. The suite is scoped to those files because the full upstream suite has unrelated locale/ICU failures on Node 24.

- **The twelve three.js cases added on Dec 23:** each symptom was reported or fixed upstream as a bug, and each repro runs on the CPU from this commit's own sources. Their suites pass at `bad`, except that `threejs-edges-extra-line` has 2 failures among its release's 1,615 tests on Node 24. A normal search identified a commit for each, but they haven't been through the private offline qualifier, so treat them as screened, not eligible. They come from one repository, and some share a release as an endpoint, but every one is a separate bug with a different introducing commit. Most `bad` endpoints are release commits; `threejs-shape-path-overlap` and `threejs-edges-extra-line` use the last `main` commit before the release branch, and `threejs-image-bitmap-cache` does so for `good`.

The `suite` commands call each project's test runner directly and leave out lint. Underscore's also preloads `node-global.cjs`, which restores a global that current Node no longer has. Suites pass at `bad`; older commits can have unrelated failures on Node 24, so do not use the suite to judge them. To qualify a suite at the reviewed bad endpoint only (without an investigation or repro run), use `node dist/agents/src/investigator/main.js suite <caseId> --run <runId>` after prefetching dependencies. This runs the declared suite in Docker against only `bad` and writes minimal private evidence under ignored `agents/state/qualification/`; it does not make a case eligible or establish boundary labels.

## Offline qualification batch

The standalone qualification entry point is intentionally offline: it never clones, starts Docker,
executes a target, or reads upstream issue pages. Its private registry/evidence must stay under the
ignored `agents/state/qualification/` directory (never in `cases/`, `runs/`, `reports/`, or Git).
From the repository root, after `npm run build`:

```sh
node dist/agents/src/evaluation/qualify-main.js init --from-cases
node dist/agents/src/evaluation/qualify-main.js screen --mirrors <trusted-shared-mirrors-dir>
node dist/agents/src/evaluation/qualify-main.js plan <caseId>...
```

`screen` checks full-mirror status, commit presence, ancestry, first-parent interval size, manifest,
locked case files, approved runtime and accidental disclosure of private references. It only produces
`screened` status, never `eligible`: a candidate becomes eligible only when private evidence records
two clean good passes, two expected bad failures, two independent label-boundary runs on both sides,
a passing suite at bad, dependency readiness and a matching identified investigation. Timeout or
other failures are recorded, not silently treated as flaky or successful. `plan` prints the existing
`prefetch` and `run` commands for human-serialized Docker work; it does not run them. Never use
`screen` output as submission evidence.

The registry supports tentative leads through `import <leads.json>`; omit endpoint refs until they
are independently established. `--from-cases` imports only existing manifests and preserves existing
private registry entries. Evidence files are named by candidate ID under
`agents/state/qualification/evidence/`; don't copy them into Git or agent-visible paths.

## Admission checklist

- [ ] Permissive license, public repository, small full clone.
- [ ] Documented as a bug, not an intentional change.
- [ ] Full SHAs; `good` is on the first-parent line of `bad`, with at least 4 commits between.
- [ ] Runs offline from source on the pinned runtime.
- [ ] The repro exits 0 on correct behaviour, and exits 1 with the signature only for this symptom. Every other failure has a different message.
- [ ] Two passes at `good` and two matching failures at `bad`, in clean containers.
- [ ] The label comes from project history, not from our engine or `git bisect`, and is proved by running the repro at that commit and its first parent.
- [ ] The behaviour changes exactly once across the interval.
- [ ] The suite passes at `bad`.
- [ ] Case ID, comments and commit messages describe the symptom only.
