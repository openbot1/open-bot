# Exact-Head CI Verification Runbook

## Purpose and authority

This runbook defines how to obtain and record CI evidence for a release-gate PR whose commit is intentionally marked `[skip ci]`. It is an evidence procedure, not an approval to merge, publish, sign, tag, or declare production readiness.

A green run on another commit, a base-branch snapshot, or an earlier PR head does not satisfy this gate. The evidence must identify the exact PR head SHA under review.

## Preconditions

Before dispatching:

1. Confirm the target PR is open and record its current full head SHA, base branch and base SHA from GitHub.
2. Confirm the intended workflow file is present on the default branch and exposes `workflow_dispatch`. A workflow_dispatch change existing only on an unmerged topic branch is not sufficient.
3. Confirm the workflow's required jobs and platform matrix from the default-branch workflow file. Do not modify CI jobs, permissions, runners, matrices, timeouts or commands as part of this procedure.
4. Confirm the maintainer has authorized the dispatch. Do not create an empty commit or alter the target PR head merely to trigger CI.

If any precondition is missing, record **NOT RUN / HOLD** and stop.

## Dispatch procedure

1. Open the repository's GitHub Actions page and select the intended workflow (currently `.github/workflows/ci.yml`).
2. Use **Run workflow** only after the default branch contains the dispatch trigger.
3. Select the target PR topic branch explicitly. Do not dispatch against `main` or a similarly named branch.
4. Start one run and immediately record its run number, run ID, event, branch, `head_sha`, `created_at`, `run_started_at` and `updated_at` from the run details/API.
5. Compare the run's full `head_sha` byte-for-byte with the PR head recorded in the preconditions. If they differ, the run is **NOT EVIDENCE FOR THIS PR**; do not infer a pass.

## Required job evidence

For the current CI workflow, record all six required jobs individually:

- `build + typecheck + test (ubuntu-latest)`
- `build + typecheck + test (windows-latest)`
- `build + typecheck + test (macos-latest)`
- `platform tests (ubuntu-latest)`
- `platform tests (windows-latest)`
- `platform tests (macos-latest)`

For each job, record job ID, name, status, conclusion, start/completion timestamps and failed step (if any). A job still `queued` or `in_progress` is **PENDING**, not pass. A cancelled, skipped, timed-out or failed required job is not green. Investigate and document the exact failure; do not hide it by counting only successful jobs.

## Acceptance and reporting

The exact-head CI evidence is **GREEN** only when:

- The run's full `head_sha` exactly equals the current PR head SHA.
- Every required job has completed with conclusion `success`.
- The PR head has not changed since the run was produced.
- Any skipped test or platform limitation is explicitly recorded and accepted by the release owner; a skip is never silently counted as a pass.

If the PR head changes, the previous run is historical evidence only and this procedure must be repeated for the new exact SHA.

The evidence report must include the PR number, branch, full head/base SHAs, workflow name, run number/ID, event, run timestamps, all job IDs/conclusions, failure details and verifier identity. Keep **PASS**, **FAIL**, **PENDING**, **NOT RUN** and **NOT APPLICABLE** distinct.

Even a green exact-head CI run is only one release-gate input. It does not by itself approve landing, snapshot push, signing, notarization, artifact publication, candidate/tag creation or production GO. Those actions require their separate evidence and explicit maintainer approval.

## Current workflow-specific limitation

This procedure becomes executable only after the `workflow_dispatch` trigger is present on the repository's default branch. Until then, record exact-head dispatch as **NOT AVAILABLE / HOLD**. Do not work around the limitation with an empty commit, a push to `main`, or an unapproved workflow change.
