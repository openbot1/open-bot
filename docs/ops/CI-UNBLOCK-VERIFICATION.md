# CI Queue Investigation & Exact-SHA Verification Runbook

**Phase:** Release Candidate & Go-Live Evidence — Slice 3/5  
**Status:** INVESTIGATION ONLY — CI is not verified green; release decision remains **HOLD**.

## 1. Purpose and evidence boundary

This runbook records the latest GitHub Actions evidence visible through the repository API and defines a safe, administrator-led diagnostic sequence. A queued run is not a completed check, and a run against a stale merge base is not evidence for the current main branch.

All run states are mutable. Re-fetch each run and its jobs before making a release decision. Preserve the exact SHA, event, run ID, attempt, timestamps, job conclusions, and reviewer evidence.

## 2. Current workflow topology

Source read-back: main SHA c4ec84843448e96ec626304d6383929a85b8a804; .github/workflows/ci.yml blob cd4b6d2debaeee02f8e6c592629b03d81dcf33c3.

- The build-test job runs on ubuntu-latest with eight test-file shards (1/8 through 8/8). Each shard runs Node 24, npm ci, the synchronized-version preflight, build, typecheck, Linux fixture setup, and its assigned test shard.
- The platform job runs on ubuntu-latest, windows-latest, and macos-latest. It performs the synchronized-version preflight, build, platform tests, and the macOS iMessage safety smoke.
- The current main workflow therefore defines **11 jobs per event**: eight Linux shards plus three platform jobs.
- Both push and pull_request trigger the workflow on all branches. The workflow file has no workflow-level or job-level concurrency group.
- PR #137 adds a separate browser-SSRF Chromium boundary job to the inherited workflow, so its current event runs expose **12 jobs**. PR #138 is stacked on #137 and inherits that job. PR #143 uses the current main workflow topology and exposes **11 jobs**.

The workflow topology describes expected jobs. It does not establish that a runner has been assigned or that any job has executed.

## 3. Exact-head queue snapshot — 2026-12-09 (refreshed after NAT64 correction)

Fresh GitHub API read-back was performed after the overlapping-Pref64 correction and #138 rebase. The rows below use the then-current immutable PR heads. All listed runs and every listed job were still queued; no job had started or completed, so no pass is claimed.

| PR | Candidate head | Base SHA / branch | Event | Run number | Run ID | Jobs | Observed state |
|---|---|---|---|---:|---:|---:|---|
| #137 | 7b0ed7b0a4ddba8e09345092a620ec04b75b9e50 | c4ec84843448e96ec626304d6383929a85b8a804 / main | pull_request | 1447 | 48240521924 | 12 | queued |
| #138 | 8500fd58888cfb6b9ffd027688aea27385a793f1 | 7b0ed7b0a4ddba8e09345092a620ec04b75b9e50 / #137 branch | pull_request | 1449 | 48240591982 | 12 | queued |
| #144 | 2d2ae2e931155deee3b34e1e80432613f63c80e6 | 73ae413c118994dc9a9828d09922fb119ad7057f / #143 branch | pull_request | 1454 | 48241023336 | 11 | queued |

The #65 row is intentionally omitted because this runbook is itself PR #65: each documentation update creates a new candidate SHA and a new CI run. Its current exact head and run are recorded in the PR description after the final documentation commit. The separate push runs for the current #137/#138/#144 heads are not substituted for the pull-request runs above. PR #137's run includes the dedicated browser SSRF Chromium boundary job. PR #138 was rebased onto the corrected #137 head and remains exactly one commit ahead / zero behind; its child-owned delta is limited to the three webhook files. Do not land it before its parent. The UI dependency chain remains #141 → #143 → #144; preserve that order.

The repository-wide queue count is time-sensitive and must not be presented as a timeless current value. The **285 queued workflow runs** figure above is the historical count captured for the earlier runbook observation. A subsequent live API read-back on 2026-12-09 reported **297 queued workflow runs** (total_count; the API listing returned only the first 100 records). The later observation and escalation request are recorded in [PR #65's follow-up comment](https://github.com/openbot1/open-bot/pull/65#issuecomment-7541941866). Re-fetch the Actions API immediately before release decisions; a queue count alone does not show that all queued runs share one cause.

### External GitHub Actions incident correlation (not a root-cause finding)

GitHub Status records a GitHub Actions/Pages disruption on **2026-12-07 19:29–20:09 UTC**. GitHub reported mitigation at 19:42 UTC and explicitly warned that users could continue seeing delays while the remaining backlog was processed. The status page currently reports Actions operational and no incident for 2026-12-08; GitHub says a detailed root-cause analysis will be shared when available ([official incident history](https://www.githubstatus.com/history)). Community users separately reported queued runs with no started jobs after that incident ([discussion #214987](https://github.com/orgs/community/discussions/214987), [discussion #215003](https://github.com/orgs/community/discussions/215003)); these are user reports, not official diagnosis.

This is relevant context, not proof that open-bot's **2026-12-09** candidate runs are remnants of that outage. The sampled candidate runs were created later and still require repository/organization administrator or GitHub Support investigation into this repository/account's runner allocation, quota/concurrency, billing, policy, runner-group authorization, and scheduler state. Do not change workflow topology or retry queues based on correlation alone.

A queued job means only that the API reports it as queued at the observation time. It does not identify whether capacity, concurrency/quota, billing, policy, runner-group authorization, or scheduler behavior is the cause. It does not mean tests ran.

## 4. PR #65 historical failure — stale merge tree, not current-main evidence

PR #65's prior candidate head was c2560e110254665008bb965befd76f4f19cc00c3. Its pull_request run #649 (ID 45909235882) completed with failure; its push run #648 (ID 45909193012) was cancelled.

The failed Windows platform and Windows build/typecheck/test jobs stopped at the Verify synchronized versions before build step. The log states that root version 0.2.0 was out of sync with:
- packages/core/src/appVersion.ts
- apps/desktop/src/appVersion.ts

Build, typecheck, and platform/full-suite steps were skipped in those Windows jobs after that preflight failure. The Ubuntu platform job and macOS platform job completed successfully; the Ubuntu full-suite job was cancelled after build/typecheck and before the test step. This is the observed outcome for that run, not a green full-suite result.

The run checked out merge commit 9d227b016be8d8eb886af53ff942bb65583c1798 against the old base snapshot 2d14cc1b73c3f9fecb4b92614c180fb15a404aec. The live compare of current main c4ec84843448e96ec626304d6383929a85b8a804 with the old PR head c2560e110254665008bb965befd76f4f19cc00c3 reports 3 commits ahead, 4 behind, and diverged. Therefore the old Windows failure must be retained as historical evidence but must not be projected onto a rebased current-main candidate. Re-fetch new exact-head CI after any branch update.

## 5. Branch protection observation — 2026-12-10 read-back

Fresh GitHub API read-back for `main` at `c4ec84843448e96ec626304d6383929a85b8a804`:

- `GET /repos/openbot1/open-bot/branches/main` explicitly returned `protected: false`.
- The same branch object returned `protection.enabled: false` and required-status-check enforcement `off`, with empty `contexts` and `checks`.
- `GET /repos/openbot1/open-bot/rulesets?includes_parents=true` returned an empty array.
- The separate `GET /branches/main/protection` detail endpoint still returned **403 FORBIDDEN** to this integration. That authorization failure does not override the explicit fields returned by the branch object.

The effective main-branch protection state is therefore **OBSERVED UNPROTECTED** in this read-back, not unknown. No repository/parent rulesets were returned, so release-tag ruleset protection is also not evidenced.

This remains a production-governance P0. An authorized repository administrator must configure a main-branch ruleset (PR requirement, required exact-head checks, no force-push/delete, narrowly scoped bypass) and a release-tag ruleset for `v*`, then provide API read-back of the actual enforcement/bypass policy. The connected integration exposes no ruleset create/update action. Do not infer successful configuration from an administrative request alone.

## 6. Safe diagnostic sequence

1. Re-fetch each candidate PR and verify its current head SHA, base SHA, draft state, mergeability, and dependency order.
2. For every required run, fetch the run record and its jobs. Record run ID, run attempt, event, head SHA, base/merge commit, status, conclusion, timestamps, job IDs/names, runner assignment, and step outcomes.
3. If jobs remain queued, ask a repository/organization administrator to inspect Actions enablement, hosted-runner quota/concurrency and billing limits, runner-group authorization (if applicable), repository/organization policy, and any relevant GitHub Status incident. Capture timestamped, redacted evidence.
4. Distinguish an unassigned queue from a workflow defect. A workflow change is allowed only when its cause and expected effect are evidenced.
5. Do not mass-cancel, mass-rerun, dispatch synthetic workflows, push empty commits, reduce the OS matrix, weaken required checks, or add continue-on-error to conceal queue failures.
6. Re-run only failed or missing required checks after the cause is known and the exact candidate SHA is confirmed.

## 7. Required acceptance packet

For one immutable candidate SHA, preserve:
- PR URL, branch, exact head SHA, base SHA, and merge commit SHA where applicable.
- Every required workflow run ID, event, attempt, URL, exact head SHA, and final conclusion.
- All expected Linux shard and platform jobs, with job IDs, OS labels, results, logs, and timestamps.
- Build, typecheck, full-suite, platform, and any security-specific runtime acceptance results.
- Explicit classification of every skip, failure, retry, and cancelled job. Unexplained or release-critical skips remain HOLD.
- Independent review on the exact head and evidence that all review findings are resolved.
- Verified branch/ruleset protection and an explicit dated GO/HOLD decision from the release owner.

For #137, acceptance must additionally include real Chromium zero-hit evidence for private/loopback destinations and an independently reviewed process-level egress boundary. The HTTP proxy, Chromium navigation tests, and removal of renderer-visible WebRTC APIs are not by themselves an OS/process network sandbox. Do not waive the residual WebRTC/direct-socket egress question without enforceable host/network evidence.

For #138, acceptance must verify the actual Node HTTP(S) transport path uses the pinned validated address, preserves TLS hostname identity, rejects mixed/private answers, and does not follow redirects. Review it only after #137's shared classifier/base is accepted.

For #143 and #144, acceptance must include exact-head CI and an independent Electron accessibility-tree/keyboard review. For #144, dynamic thread-search-result selection now has renderer test source for both Enter and Space activation, but it remains unexecuted until the exact-head renderer run completes. DOM title/aria-label equality is useful regression coverage but is not a substitute for an independent accessibility acceptance check.

## 8. Historical queue snapshot — 2026-11-27

The initial runbook observation concerned candidate e4626e8d6262ff531854322278c72221a7b1c0bc on base 2d14cc1b73c3f9fecb4b92614c180fb15a404aec:
- Push run #643, ID 45897416251.
- Pull-request run #644, ID 45897423615.
- Both were observed queued, each exposing six jobs at that time.

This historical snapshot is retained for traceability only. It does not describe the current 11-job main workflow or current candidate heads.

## 9. Authoring boundary and release decision

This update was authored through GitHub-only source read-back and GitHub Git Data APIs. No local test, build, typecheck, or runtime execution was performed by this author. Reopening CI on the updated branch does not imply success.

The release decision remains **HOLD** until current exact-SHA CI, runtime/security acceptance, independent review, and administrator-verified branch protection are complete and accepted by the release owner. No GO decision is made by this runbook.