# Windows CI Fast-Failure Evidence Record — 30 Nov 2026

**Disposition:** ROOT CAUSE UNKNOWN — evidence captured; release remains **HOLD**.  
**Evidence source:** GitHub Actions logs and GitHub file objects for the PR #77 candidate.  
**Purpose:** preserve what the failing Windows jobs actually reported without treating the diagnostic as a proven explanation.

## 1. Candidate and workflow identity

- Repository: `openbot1/open-bot`
- PR: [#77 — Windows fast-failure investigation runbook](https://github.com/openbot1/open-bot/pull/77)
- PR head SHA: `15449281601a993e507ba50828c2d3a7c167df81`
- PR merge commit checked out by the workflow: `e3b82e1a4c1e601db7728c0d7d82b57d73a08188`
- Base commit in that merge: `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`
- Workflow run: [46387670143](https://github.com/openbot1/open-bot/actions/runs/46387670143)

The checkout log explicitly fetched `refs/remotes/pull/77/merge` and checked out the merge commit above. Evidence below is scoped to that merge candidate, not to an unrelated local tree or another branch.

## 2. Windows jobs and observed outcomes

| Job | Job ID | Conclusion | Failed-step timestamp (UTC) | Exit |
|---|---:|---|---|---:|
| platform tests (windows-latest) | 141741984738 | failure | 2026-11-30 09:08:46.854Z | 1 |
| build + typecheck + test (windows-latest) | 141741985265 | failure | 2026-11-30 09:09:16.795Z | 1 |

Both jobs completed checkout, Node setup and `npm ci`. Both failed at the workflow step `Verify synchronized versions before build`. Build, typecheck and platform/test steps after that point were skipped in the affected job.

At the same run snapshot, `platform tests (ubuntu-latest)` completed successfully; the Ubuntu build/test job was still in progress, and both macOS jobs were queued. Those states do not establish a green matrix.

## 3. Runner and execution context from raw logs

Both Windows logs report:

- Operating system: Microsoft Windows Server 2025, build `10.0.26100`.
- Runner: `2.338.2`.
- Hosted image: `windows-2025-vs2026`, image version `20261123.321.1`.
- Git: `2.56.1.windows.1`.
- Node: `v24.22.3`.
- npm: `11.19.1`.
- Shell: PowerShell 7 (`pwsh.EXE`).
- Checkout working directory: `D:\\a\\open-bot\\open-bot`.

The logs show that dependency installation completed before the failing command. The runner image and tool versions are observations from this run only; do not generalize them to every Windows failure.

## 4. Exact failing command and diagnostic

The workflow invoked:

```text
npm run version:check
> node scripts/sync-version.mjs --check
```

Both Windows job logs then emitted the same diagnostic:

```text
Version metadata is out of sync with root version 0.2.0:
- packages/core/src/appVersion.ts
- apps/desktop/src/appVersion.ts
Run "npm run version:sync" to update it.
```

Both processes exited with code `1`. This records what the command printed; it does not independently prove that the reported files were semantically or byte-for-byte out of sync.

## 5. Correlated GitHub source-object inspection

The following files were fetched from the exact PR merge commit `e3b82e1a4c1e601db7728c0d7d82b57d73a08188` through the GitHub repository file API:

- Root `package.json`: version field is `0.2.0`.
- `packages/core/src/appVersion.ts`: rendered source declares `APP_VERSION = "0.2.0"`.
- `apps/desktop/src/appVersion.ts`: rendered source declares `APP_VERSION = "0.2.0"`.
- Both generated TypeScript paths returned the same Git blob SHA: `09a39fc7a923c229b37321591d5b56e59c8c2b55`.
- `scripts/sync-version.mjs` constructs the expected generated source and compares it with the file contents using strict string inequality (`currentSource !== generatedVersionSource`).

This is a genuine discrepancy between the Windows command's diagnostic and the source objects visible through GitHub at the exact merge commit. The GitHub file API view is not a capture of the bytes read by the Windows process at runtime, and the logs do not print those bytes or the generated expected buffer. Therefore this record does **not** resolve the discrepancy or establish its cause.

## 6. Required next evidence — no remediation yet

Before any code or workflow change, an owner-authorized, controlled reproduction on the exact candidate/workflow revision must preserve:

1. Raw bytes read by the process for each reported file, plus a separately captured expected generated buffer.
2. The exact resolved paths, working directory and process invocation.
3. Relevant checkout and Git configuration as observed in that runner.
4. The original failed run and reproduction run IDs, attempts, job IDs and complete logs.

Capture these as read-only observations before any transformation. Do not run `version:sync`, edit version values, rewrite files, alter line endings or Git attributes, change workflow behavior, bypass the check, or mass-rerun jobs as a substitute for evidence.

## 7. Final disposition

**ROOT CAUSE UNKNOWN.** The failing command and its printed diagnostic are now preserved alongside the source-object evidence that appears consistent at the version-literal level. The missing evidence is the exact runtime input and expected generated bytes observed inside the failing Windows process. No fix is proposed or authorized by this record. Release remains **HOLD**.
