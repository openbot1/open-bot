## Cycle 22:08 +07 — isolate imessage opener hang, hard-kill test runner, new #111 (2026-12-04)

### Snapshot and scope

- Cycle time: **22:08 +07, Friday 2026-12-04**; live GitHub read-back for this update: approximately **22:41–22:43 +07**.
- Local values below were supplied as the latest Muse-verified local checkout snapshot, not measured by this GitHub-only author: local `main` `5ee33a1c`, 3,992 tracked files / 1,532,490 lines.
- GitHub remote `main`: `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`, unchanged.
- At cycle entry: 52 open PRs through #110, all Draft, zero land-ready, gate HOLD. After opening #111, latest public PR inventory read: **53 open PRs, all 53 Draft**.
- User-reported local UI branch `ui/polish-p0`: HEAD `83fe448e`, 46 changed files vs main. It remains local/unpushed. This cycle did not inspect, check out, edit, push or create a UI PR.
- PRs #49–#66 remain blocked pending Huy's separate authorization and were not touched.

### Root cause — test 9 calls the real Linux opener

The direct job log read reported by Huy at 22:24–22:28 +07 identified test 9 as the first test with a START and no END in both #972 and #973:

`draftImessage core: darwin open fallback writes a file when open fails (Linux host)`.

- #973 job START: `2026-12-04T15:15:50.503Z`; no END after more than 12 minutes at the user's log read.
- #972 job START: `2026-12-04T15:16:09.522Z`; no END after about 10 minutes at that read.
- The source test passes `platform: 'darwin'` while running on a Linux CI host.
- `packages/core/src/connectors/imessage.ts` treated that override as permission to run the real host command `open` synchronously via `spawnSync('open', [url], { encoding: 'utf8' })`, with no timeout. If the Linux compatibility opener/desktop integration waits indefinitely, the synchronous call blocks the Node test worker event loop. A node:test timeout cannot reliably interrupt a synchronous native child-process call. The hypothesis is strongly supported by the test and implementation; the precise internal wait inside the host `open` process was not traced.
- This explains why a 120-second Node test timeout did not produce an END in the instrumented in-process harness. It is consistent with (but does not by itself prove every detail of) the earlier #962 5/16 run: `connectors-v07.test.mjs` pending 2,392,086 ms and exit 124 after a 40-minute watchdog.

### New fix PR #111

- PR: https://github.com/openbot1/open-bot/pull/111 — `[DRAFT][HOLD] fix(ci): bound iMessage opener and hard-isolate connectors-v07 tests`.
- Branch: `fix/connectors-v07-imessage-process-timeout-20261204`.
- Base: `main` at `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`. This fix is based directly on main rather than #109's diagnostic-only branch so production source, test and CI harness can be reviewed independently of a temporary diagnostic branch.
- Head SHA: `4e3ea3e2a90041d139045874f8e2ac95fe304fdf`.
- Diff: 4 files, +187 / −15: `.github/scripts/run-connectors-v07-tests-isolated.mjs` (new), `.github/workflows/ci.yml`, `packages/core/src/connectors/imessage.ts`, `tests/connectors-v07.test.mjs`.
- Source fix: simulated `platform: 'darwin'` on a non-Darwin host no longer runs the host opener; it writes the file draft. On a real macOS host, `open` is bounded to 3 seconds, unused stdio is ignored, and timeout sends `SIGKILL` before falling back to the file.
- Runner fix: enumerate the expected 16 top-level test names and run each test serially in a separate Node child process. Emit UTC START/END, elapsed milliseconds, exit/signal and watchdog markers. A 120-second external watchdog kills the POSIX process group with `SIGKILL`; Windows uses `taskkill /T /F`. The next test can then run and the final summary counts pass/fail/timeouts.
- CI: exact-branch diagnostic job on Ubuntu; normal full-suite and platform jobs are skipped only on this PR's own branch. This diagnostic job is not a substitute for acceptance CI.
- PR remains Open / Draft / HOLD. No main commit/push, merge, Ready transition or release GO.

### #111 exact-PR CI evidence — run #985

- Run #985: https://github.com/openbot1/open-bot/actions/runs/47367294709; ID `47367294709`; event `pull_request`; head SHA `4e3ea3e2a90041d139045874f8e2ac95fe304fdf`.
- Job `diagnostic only — connectors-v07 (one killable process per test)`, ID `145160450717`: **Success**. Checkout, Node 24 setup, dependency installation, full repository build and isolated runner all succeeded. The regular full-suite and platform matrices were skipped by the exact-branch guards.
- Test log window: `2026-12-04T15:42:26.417Z` to `15:42:28.562Z` (about 2.15 seconds for all 16 child invocations).
- All 16 named tests: **16 pass / 0 fail / 0 timeouts**:
  1. INTEGRATION_TOOLS exports 29 tools; sends need approval, reads do not.
  2. unbound INTEGRATION_TOOLS: external tools fail with a clear not-connected error, no token.
  3. slack tools via mock fetch: list channels, read, send; token only in header, never in output.
  4. slack API error surfaces as a clear Error string (no token leak).
  5. email tools via mock fetch: list, read full message, send (raw RFC822 decodes).
  6. email_read without a token: clear connect guidance, no fetch attempted.
  7. teams tools via mock fetch: list teams+channels, send.
  8. imessage_draft on Linux writes a draft file and never claims it sent.
  9. draftImessage core: darwin open fallback writes a file when open fails (Linux host).
  10. parseTranscript: txt, vtt and json formats.
  11. summarizeTranscript is rule-based: decisions and action items split out, no model call.
  12. meeting tools: import txt transcript + summarize stored transcript (real files).
  13. meeting_transcript: missing file -> clear Error, not a throw.
  14. session box core: create/snapshot/restore round-trip, list, destroy.
  15. session box tools: create, snapshot, list, restore, destroy end to end.
  16. connector OAuth framework: auth URL, code exchange, refresh, registry, vault store.
- Test 9 in #985: START `15:42:27.488Z`; END `15:42:27.625Z`; elapsed 137 ms, exit 0, not timed out. It was the formerly hanging case.
- Final log line: `total=16 passed=16 failed=0 timed_out=0`.
- This is exact-PR Ubuntu diagnostic/build evidence, not a full-suite acceptance gate. Muse must independently inspect the change and decide whether the runner implementation meets production standards.

### #972 / #973 — previous diagnostic runs still not terminal

At the latest run-level and job-level re-read around 22:41 +07:

- #972 (push, ID `47362495920`, head `94418b5893030fc8d6da2d2940c013e3f4d446f8`) remains `in_progress`; diagnostic job `145143479399` remains `in_progress`.
- #973 (pull_request, ID `47362513646`, same head) remains `in_progress`; diagnostic job `145143534900` remains `in_progress`.
- Huy's live browser-log read identified the ninth test as the unmatched START, but a subsequent GitHub Actions job-log API read by this author continued to return `404 BlobNotFound` while those jobs were active; opening the direct job pages through this web session also failed. No terminal TAP summary or final run conclusion was independently retrievable in this read window. Do not claim #972/#973 have completed or use them as acceptance evidence.
- The 60-minute job caps had not yet expired at the 22:41 read-back. Keep their run-level state as In progress.

### #949–#952 and #963 — current job-level snapshot

All five runs remain In progress in the latest read-back; each acceptance run still has its Ubuntu shard 1/4 running. The other six jobs have succeeded; diagnostic-only jobs are skipped by design.

| Run | Run ID | Current state |
|---|---:|---|
| #949 | `47310601135` | 6 successful jobs; Ubuntu shard 1/4 running |
| #950 | `47310607199` | 6 successful jobs; Ubuntu shard 1/4 running |
| #951 | `47310614664` | 6 successful jobs; Ubuntu shard 1/4 running |
| #952 | `47324224095` | 6 successful jobs; Ubuntu shard 1/4 running |
| #963 | `47352033052` | 6 successful jobs; Ubuntu shard 1/4 running |

- #949 reported cap: approximately **22:47:34 +07**; it had not reached a terminal conclusion at the 22:41 read.
- #950 and #951 are exact-head runs for PR #107, SHA `00050f0696b5696fd3092c8f74aa3db087465f39`, but each is still only **6/7** jobs because shard 1/4 is running. **PR #107 is not land-ready.** Required predecessor order #105 → #106 → #107 remains; do not land from these incomplete runs.
- #952's reported cap remains approximately 00:14:52 +07 on 2026-12-05. #963 also has no terminal shard-1 result.

### Runs #974–#978 (PR #110)

Latest run-level states:

| Run | Run ID | Event / head | Run-level status |
|---|---:|---|---|
| #974 | `47363348630` | push / `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` | In progress |
| #975 | `47363354018` | push / `de7d3d6c4c711f32ee4fa72b5ec62eb6497ae1d0` | In progress |
| #976 | `47363367679` | pull_request / `de7d3d6c4c711f32ee4fa72b5ec62eb6497ae1d0` | In progress |
| #977 | `47363651464` | push / `d0bd0614c2a4894059d81bcce334d08fc244d6f1` | Queued |
| #978 | `47363667951` | pull_request / `d0bd0614c2a4894059d81bcce334d08fc244d6f1` | Queued |

Job-level read-back shows completed Windows build/test and Windows platform jobs are failing on these PR #110 runs. The corresponding Ubuntu platform jobs and (where completed) macOS platform jobs succeed, while some Ubuntu/macOS build-test jobs remain running or queued. No aggregate result is terminal yet; these are not PASS.

### CI tally — #888 through #978

GitHub Actions API inventory for `.github/workflows/ci.yml`:

- **91/91** run numbers present in inclusive range #888–#978; zero missing.
- Count each workflow run once by run-level conclusion/status, not by jobs.

| Run-level state | Count |
|---|---:|
| Failure | 59 |
| In progress | 10 |
| Cancelled | 11 |
| Success | 2 |
| Skipped | 7 |
| Queued | 2 |
| **Total** | **91** |

The ten in-progress runs are #949–#952, #963, #972–#976. The two queued runs are #977 and #978.

New PR #111 branch pushes also created runs #979–#984, and the PR event created #985. Those later runs are outside the requested #888–#978 tally. At read-back, #985 is In progress as a whole run even though its isolated diagnostic job has already concluded Success; do not mix this later PR run into the bounded tally.

### UI research hand-off — no UI PR, no local branch change

The local coordinator branch is reported as `ui/polish-p0` HEAD `83fe448e`, with 46 changed files vs main. It remains local/unpublished. No changes or PR were made by this cycle. The full product UI hand-off spec is in this cycle record's UI follow-up section below; it covers Settings, Dashboard, Marketplace, active Chat, Tools, projects/sessions, branches/worktrees, agent activity, approvals, logs, terminal/editor/diff and empty/loading/error states.

### Production boundary

- Release gate remains **HOLD**, zero land-ready.
- #49–#66 remain locked pending Huy's separate authorization and untouched.
- #105 → #106 → #107 ordering remains in force. #950/#951 are incomplete at 6/7, not green 7/7.
- PR #109 remains Open / Draft / HOLD and records the old diagnostic lane.
- PR #111 remains Open / Draft / HOLD, despite #985's 16/16 diagnostic success.
- No merge, main-branch commit, main push, Ready transition, candidate freeze, signing, notarization or release GO.
- PR #89 was not modified. Its body remains about 261,141 UTF-8 bytes of 262,144 bytes (1,003 bytes remaining, as previously read); this companion PR remains the continuation record.
- Authoring was GitHub-only. The CI job performed its own checkout, dependency installation, build and isolated test execution; this author did not run local build/test/typecheck or a local YAML parser.

**Disposition:** the test-9 root cause is strongly supported and the targeted fix + hard-kill harness passed all 16 connector tests on exact PR CI. Keep #111 Draft + HOLD pending independent review and complete acceptance/full-suite evidence. #972/#973 and #949–#978 retain the incomplete/live states above.


---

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
