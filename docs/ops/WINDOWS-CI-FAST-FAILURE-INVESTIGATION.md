# Windows CI Fast-Failure Investigation Runbook

**Snapshot:** 2026-11-30 16:01 +07  
**Status:** INVESTIGATION ONLY — root cause unknown; release gate remains **HOLD**.  
**Scope:** Windows GitHub Actions failures that terminate before build/typecheck/test.

## 1. Purpose and non-goals

This runbook defines an evidence-preserving investigation for fast failures on `windows-latest`. It does not diagnose the current failures, change the workflow, alter version metadata, prescribe a line-ending change, or authorize a retry or release.

The current investigation must keep the root cause **UNKNOWN** until the exact failed command, raw output, exit status, and relevant runner/checkout state have been captured and independently correlated. A step title is not a root-cause diagnosis.

## 2. Observed boundary

The 29–30 Nov observations supplied for this cycle describe Windows jobs failing quickly (approximately 29–64 seconds) while completed Ubuntu/macOS jobs in the same observed workflows pass. Re-read every run before acting; these observations are not a current status guarantee.

In the inspected workflow records, Windows jobs reached setup, checkout, Node setup and dependency installation. The step named `Verify synchronized versions before build` was marked failed, and downstream build/typecheck/test steps were skipped. This identifies the reported failure boundary only. It does **not** establish why the command failed, which bytes or environment caused it, or whether the step itself is defective.

A cancelled or skipped Ubuntu/macOS job is not a pass. A successful platform job does not turn a failed Windows matrix job green.

## 3. Evidence packet — capture before retry or modification

For each failed Windows job, preserve a timestamped packet containing:

1. Workflow run ID, attempt, event, branch, exact full `head_sha`, workflow file revision, job ID/name, runner label, status/conclusion and start/completion timestamps.
2. The complete raw log for the failed step, including the exact command, stdout, stderr and process exit code. Do not rely on the step title or a shortened UI excerpt.
3. The preceding setup, checkout, Node setup and dependency-install logs, plus the runner image/version information exposed by GitHub.
4. The exact checkout state: commit SHA, working-tree status, Git version, relevant Git configuration (including line-ending settings), shell, working directory and path spelling/case.
5. Runtime/tool versions actually used by the job (Node, npm and package-manager configuration) and the relevant environment-variable **names and non-secret values**. Redact tokens, credentials, private paths and other sensitive values.
6. For any generated or compared source file involved in the failed command, preserve raw bytes and a separate text rendering. Record byte-level newline/encoding observations without rewriting the file.
7. The corresponding same-SHA Ubuntu/macOS run and job records, explicitly distinguishing success, failure, cancellation, skip and still-running states.

Store the packet with restricted access. Do not paste secrets, full environment dumps, signing material, tokens or credential-bearing URLs into a PR.

## 4. Investigation sequence

### A. Refresh the exact run

Re-fetch the workflow run and its latest-attempt jobs immediately before analysis. Confirm that every record refers to the intended full candidate SHA. Record the run attempt; a rerun is a distinct attempt and must not overwrite the earlier evidence.

### B. Read the complete failed-step log

Identify the exact command and first causal error in the raw log. Separate the command's own diagnostic from cleanup/post-step messages. If the log is incomplete or unavailable, record **INSUFFICIENT EVIDENCE** and keep HOLD.

### C. Compare only equivalent executions

Compare Windows with Ubuntu/macOS only when the workflow revision, candidate SHA, relevant inputs and step are equivalent. Record differences as observations; do not infer causation from OS correlation alone.

### D. Preserve checkout and byte-level evidence

If the failing command compares generated files, capture the checked-out file bytes, generated expected bytes, encoding/newline representation, Git attributes/configuration and working-tree state before any transformation. Do not normalize, sync, rewrite, or otherwise mutate the checkout during evidence collection.

### E. Reproduce only under an approved controlled run

A maintainer may authorize a controlled reproduction on the exact same SHA and workflow revision after the original evidence packet is preserved. Change one variable at a time and retain both baseline and reproduction logs. Do not push empty commits, dispatch speculative workflows, or mass-rerun queued/failed jobs as a diagnostic substitute.

### F. Assign a cause only when proven

Use one of these dispositions:

- **ROOT CAUSE CONFIRMED** — direct evidence identifies the failing condition and an independent reproduction or equivalent corroboration supports it.
- **ROOT CAUSE PROBABLE** — evidence strongly narrows the cause but lacks independent reproduction; release remains HOLD.
- **ROOT CAUSE UNKNOWN** — logs, runner state or reproduction are insufficient; release remains HOLD.
- **INFRASTRUCTURE UNAVAILABLE** — required GitHub/runner evidence cannot be obtained; record owner and next evidence request; release remains HOLD.

Do not convert a probable or unknown cause into a code change by guesswork.

## 5. Change-control prohibitions

Until the cause is confirmed, do not:

- change product/workspace version values or version-sync behavior;
- change line endings, Git attributes, generated files or checkout configuration;
- bypass, skip, soften or mark the failing gate as `continue-on-error`;
- move the failure later in the workflow to make the job appear green;
- claim that skipped build/tests passed;
- treat another OS's success, a cancelled run, a docs-only guard, or a local result as Windows CI acceptance.

Any proposed remediation must be a separate, minimal change tied to the proven cause, with a regression test that fails on the captured baseline and passes after the change.

## 6. Exit criteria

Windows CI investigation is complete only when the evidence packet is independently reviewable, the root cause and affected boundary are explicit, and a separately reviewed remediation (if required) passes the relevant Windows job on the exact candidate SHA. The complete required matrix must then finish with successful conclusions; cancellations, queued jobs, skipped required checks and unexplained test skips remain **HOLD**.

**Current disposition: ROOT CAUSE UNKNOWN — INVESTIGATION ONLY — RELEASE HOLD.**
