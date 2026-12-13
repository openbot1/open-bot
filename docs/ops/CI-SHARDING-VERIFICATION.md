# CI Sharding Verification Runbook

Status: operator procedure only; not a CI pass, release approval, or authorization to change workflow policy.

## Purpose

Define the evidence required before accepting the four-way full-suite sharding experiment represented by PR #85. A passing platform-smoke job is not a full-suite shard pass, and results from an earlier commit do not validate a later PR head.

## Exact-head preconditions

Before evaluating a sharding run:

1. Record the PR number, exact head SHA, base SHA, workflow file path, and the run ID.
2. Confirm the run's `head_sha` equals the PR's current head SHA. Reject base-snapshot runs and runs attached to a branch whose actual head SHA differs.
3. Confirm the run is for the intended workflow revision and that its job matrix contains all four full-suite shards on each required OS: Ubuntu, Windows, and macOS.
4. Confirm `fail-fast: false` and the configured per-job timeout from the exact workflow revision. Do not infer these settings from a different PR or a later workflow file.
5. Preserve the run URL, job IDs, conclusions, and timestamps as evidence.

## Required acceptance inventory

A complete four-way matrix requires 12 full-suite jobs:

- Ubuntu: shards 1/4, 2/4, 3/4, 4/4.
- Windows: shards 1/4, 2/4, 3/4, 4/4.
- macOS: shards 1/4, 2/4, 3/4, 4/4.

The separate platform-smoke jobs must be reported independently. They do not replace any of the 12 full-suite jobs.

For every full-suite job, record:

- OS and shard index;
- exact run ID and job ID;
- final conclusion;
- build and typecheck outcomes;
- test summary (total, passed, failed, skipped);
- timeout/cancellation status and elapsed time;
- failing test names and diagnostic evidence when not successful.

## PASS / HOLD rules

**PASS for the sharding experiment** requires all 12 full-suite jobs to complete successfully on the exact PR head, all required platform-smoke jobs to complete successfully, and no missing shard, cancelled shard, or unresolved timeout. Test totals must be recorded per shard; do not add counts across overlapping retries.

**HOLD** if any job is queued or in progress, any shard is cancelled, any job fails, the run targets a different SHA, the matrix is incomplete, or logs do not provide enough evidence to classify the result. A timeout is not a pass and must not be silently converted into a skip.

A failed shard requires root-cause classification before proposing a fix. Distinguish at least: workflow/runner setup, OS-specific compatibility, test fixture/environment assumptions, product regression, resource exhaustion, and timeout. Do not widen timeouts or alter sharding solely to make a run green without evidence.

## Historical PR #85 experiment — known observed result

The recorded final result for the two PR #85 runs on head `1b0a27968f5d5aa44df228164afa17daaf9c13b6` was 30 jobs total: 7 success, 12 failure, 11 cancelled, 0 queued, 0 in progress. Per-run: `46595814470` had 4 success / 7 failure / 4 cancelled; `46595753542` had 3 success / 5 failure / 7 cancelled.

Only Ubuntu shard 2/4 was a successful full-suite shard across those two runs. The macOS shard 4/4 run reported 3,335 tests: 3,279 passed, 26 failed, 30 skipped. The two Ubuntu shard 4/4 jobs ended at the configured 330-minute limit. These outcomes are historical evidence for that exact head only; they are not a current-main or current-#67 result.

## Verification boundary

This document defines an evidence protocol only. It does not run tests, dispatch workflows, change workflow configuration, change timeout values, authorize retries, approve a merge, or declare PR #85 accepted. The PR remains subject to independent review and fresh exact-head CI evidence.
