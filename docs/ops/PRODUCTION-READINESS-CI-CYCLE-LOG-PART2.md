# Production readiness and CI run log — part 2

This append-only companion continues the production-readiness and CI evidence work tracked in PR #89. It deliberately keeps the cycle journal out of PR #89's nearly full body.

## Cycle identity

- Cycle requested: **21:38 +07, Friday 2026-12-04**.
- GitHub evidence read-back: approximately **22:14–22:17 +07, 2026-12-04**.
- Repository: `openbot1/open-bot`.
- Remote `main` read from GitHub: `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` (`snapshot: local main 5ee33a1c (PRs #45, #46, #47)`).
- Local checkout values supplied as Muse's direct local measurements at cycle entry, not independently measured by this GitHub-only author: local `main` `5ee33a1c6e87a25bbb12a45b144bc3fc3acd85ef`; 3,992 tracked files / 1,532,490 lines.
- Local UI branch reported at cycle entry: `ui/polish-p0` HEAD `4fa0fa0b`. This branch was not inspected, checked out, edited or pushed.
- Cycle-entry PR inventory reported by Muse: 51 open PRs through #109; 0 land-ready; release gate HOLD. The new continuation PR created from this cycle's documentation work is #110; re-read the open-PR count after creation.

## PR #109 — workflow syntax blocker corrected; diagnostic now scheduled

### Root cause

At PR #109 head `01ae124e793ee9a80ed62c5e8e3202c1c74be1af`, `.github/workflows/ci.yml` ended at the incomplete final platform step:

```yaml
      - name: Install dependencies
```

The `platform` job had no `run:` / `uses:` for that step and the remaining job body was absent. GitHub rejected the entire workflow before creating jobs. This explains the zero-job/check-run failures on runs #967–#971. The helper's earlier SyntaxError was already corrected separately; the helper itself was not the cause of this workflow-parser error.

### Change made on the PR branch only

- PR: #109, `[DRAFT][HOLD] ci: isolate connectors-v07 test-file hang`.
- Branch: `diagnostic/connectors-v07-file-20261204`.
- Base: `diagnostic/shard1-halves-20261204`, base SHA `6199cf3ba60b76b78efe4cbec516e5adb7b5b608`.
- Previous head: `01ae124e793ee9a80ed62c5e8e3202c1c74be1af`.
- Repair commit: `94418b5893030fc8d6da2d2940c013e3f4d446f8` — `fix(ci): restore complete platform job in connectors diagnostic workflow`.
- New head read-back: `94418b5893030fc8d6da2d2940c013e3f4d446f8`.
- Only `.github/workflows/ci.yml` was changed in this repair commit. The omitted platform tail was restored: `npm ci`, synchronized-version check, build, and `tests/platform.test.mjs`. Existing branch guards and the dedicated file-diagnostic job were retained.
- PR remains Open / Draft / HOLD. No commit was made to `main`.

### New CI executions

Both the branch-push event and pull-request event created workflow runs for the repair commit:

| Run | Event | Run ID | Status at read-back |
|---|---|---:|---|
| #972 | push | 47362495920 | In progress |
| #973 | pull_request | 47362513646 | In progress |

Both runs created the job named **`diagnostic only — connectors-v07 file (per-test timeout + timestamps)`**. On run #973, job ID `145143534900` had completed setup, checkout, Node 24 setup and dependency installation; the Build step was still in progress. The Linux test tools, Python setup, fixture generation, prepare-helper step and 16-test run step had not started at that read-back. Run #972 had the same diagnostic job in progress (job ID `145143479399`).

Therefore the workflow-parser blocker is cleared enough for GitHub to create the intended job, but **the 16 tests have not yet run**. No per-test START/END timestamps, TAP results, or identified hanging test are available at this snapshot. Do not claim diagnostic completion or a test-level diagnosis. Re-read both runs after the build and preparation steps complete.

### Previous #109 attempts

- #964 and #965: completed / skipped.
- #966: failed on the earlier head `319d57fa84149891bc382b91a6a2746ad9c7c217`; the prepare step hit the nested-template-literal SyntaxError. The target test step did not run.
- #967–#971: completed / failure with no jobs/check-runs because GitHub could not parse the workflow. The affected heads were `4d46d8b20dfa72edffd8ae94fcd81de767461362`, `c06d1711afa4188970092eac92ea1a8f8af9fa17`, `98636eb8b9129c49240bc2765118e2a8321bcd14`, `d1da17169ad907de2ba8db6d9245599195ee9177`, and `01ae124e793ee9a80ed62c5e8e3202c1c74be1af`.
- These runs provide no result for the 16 connectors-v07 tests.

## Existing long-running CI executions

Latest job-level read-back showed:

- Runs **#949, #950, #951 and #952** all remain In progress. Each has 6 successful jobs, Linux shard 1/4 still running, and one diagnostic-only job skipped.
- Run IDs: #949 `47310601135`; #950 `47310607199`; #951 `47310614664`; #952 `47324224095`.
- Reported job caps (+07): #949 22:47:34; #950 22:47:37; #951 22:49:43; #952 00:14:52 on 2026-12-05. Their shard-1 jobs had not concluded at the read-back.
- Run **#963** (push; run ID `47352033052`; head `6199cf3ba60b76b78efe4cbec516e5adb7b5b608`) also remains In progress: 6 successful jobs, Linux shard 1/4 active, and the diagnostic jobs skipped.
- Run #962 (PR event; run ID `47340275760`) is terminal failure. Half 5/16 hit its 40-minute process cap (exit 124); `tests/connectors-v07.test.mjs` remained pending for 2,392,086 ms. TAP: 829 tests / 827 pass / 1 fail / 1 cancelled / 0 skipped. Half 13/16 succeeded: 805 tests / 804 pass / 0 fail / 0 cancelled / 1 skipped. Separate assertion failure: `tests/eval-harness-v3-runner.test.mjs:377`, expected Docker args to contain `node:22-slim:latest`.

## CI run tally — #888 through #973

Live GitHub Actions API inventory for workflow `.github/workflows/ci.yml`:

- **86 / 86** run numbers present in the inclusive range #888–#973; no missing run number.
- Count each workflow run once by run-level conclusion/status, not by number of jobs.

| Run-level state | Count |
|---|---:|
| Failure | 59 |
| In progress | 7 |
| Cancelled | 11 |
| Success | 2 |
| Skipped | 7 |
| Queued | 0 |
| **Total** | **86** |

The seven in-progress runs at this snapshot are #949–#952, #963, #972 and #973. The seven skipped runs are #953, #955, #957, #959, #961, #964 and #965. Run #966 is counted as failure; #967–#971 are also counted as failure despite having no jobs because the workflow file was rejected before job creation.

## UI assessment — P0-B only

P0-A is being implemented by the local coordinator on `ui/polish-p0`; this branch was not touched. P0-B groups 39 navigation entries. The concept is separable, but it is **not yet safe to implement concurrently on main** without first comparing P0-A's changed-file list: both slices may touch the same sidebar/navigation shell, active-route state, shared styles or component hierarchy.

Safe boundary for a later P0-B slice: modify only the navigation grouping/filter component and its data/labels, preserve every destination and keyboard/active-state behavior, and avoid shell layout/sidebar files changed by P0-A. Until the P0-A file list is available for a disjointness check, keep P0-B at specification/review stage. No UI PR was opened in this cycle.

## Production boundary and verification limits

- Release gate remains **HOLD**; no PR is declared land-ready.
- PRs #49–#66 remain execution-restricted and were not checked out, applied, built, tested, imported or otherwise touched.
- `ui/polish-p0` was not touched.
- No merge, main-branch commit, main push, Ready transition, or production release action occurred.
- Authoring and source inspection were GitHub-only. No local build, test, typecheck or local YAML validation was run by this author. GitHub Actions execution is the only runtime evidence described above.
- PR #89 was not edited. Its body was read back at **261,141 UTF-8 bytes / 262,144 bytes**, leaving **1,003 bytes**; this companion file is the continuation record.

**Disposition:** #109 remains Draft + HOLD until run #972/#973 execute all 16 tests and their START/END markers and TAP output are independently reviewed. This documentation PR is also Draft + HOLD and is not a release approval.


## Follow-up read-back — diagnostic test process has started

A subsequent GitHub job-step read-back (after the initial 22:14–22:17 +07 snapshot above) confirms that both run #972 and run #973 advanced beyond the state captured earlier:

- Run #972 job `145143479399`: Build, Linux dependencies, Python 3.12, fixture generation and **Prepare instrumented single-file test copy** are all completed successfully. Step **Run only connectors-v07 with 120-second per-test timeout** is now `in_progress`.
- Run #973 job `145143534900`: the same setup/build/prepare steps completed successfully; the exact 16-test runner step is also `in_progress`.
- A live attempt to retrieve each active job's log through the GitHub Actions job-log endpoint returned `404 BlobNotFound` while those jobs were still running. No START/END lines or TAP output were exposed through that endpoint at this read-back.
- This changes the state from “test step not yet started” in the earlier snapshot to **“test step running”** now. It does not yet establish a per-test result, the number completed, a timeout, or which test hangs. Do not infer any of those outcomes until a completed/readable log is available.

The workflow syntax blocker is resolved at the job-scheduling level: GitHub parsed the corrected workflow and created the dedicated job on both push and pull_request events. PR #109 remains Open / Draft / HOLD.
