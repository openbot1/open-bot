# Snapshot Reconciliation — Drift-26 Evidence Register

Snapshot evidence date: 2026-12-02 06:01 +07
Repository: openbot1/open-bot
Decision: **HOLD — public source snapshot is missing 18 tracked binary files; no binary restoration or final reconciliation has been authorized or completed.**

## 1. Purpose and scope

This register replaces the obsolete 2026-11-28 snapshot record. It records the current operator-verified local/public source identities, the exact 18-file binary discrepancy, the confirmed snapshot-push failure mode, the immediate CI containment, and the durable remediation decision.

This is an evidence and control document only. It does not push files, alter `main`, create a release candidate, merge PRs, authorize signing, or grant production GO.

## 2. Current source identities

| Item | Value | Evidence attribution |
|---|---|---|
| Local `main` | `5ee33a1c` (8-character prefix only) | Operator-verified local repository |
| Local commit count | 2,235 | Operator-verified local repository |
| Local tracked files | 3,992 | Operator-verified local repository |
| Local line count | 1,532,490 | Operator-verified local repository |
| Local working tree | CLEAN | Operator-verified local repository |
| Public GitHub `main` | `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` | GitHub PR/base read-back |
| Public snapshot label | Snapshot of local `5ee33a1c`, PRs #45, #46 and #47; created 2026-11-29 | Operator-verified snapshot record |

The local full 40-character commit SHA was not supplied to this GitHub-only authoring session. Do not expand `5ee33a1c` into a guessed full SHA. The public full SHA above is the base SHA read back from live PR metadata (including PR #67 and PR #88).

The verified tree comparison reports that public `main` is the local source tree minus exactly the 18 binary paths listed below. This document attributes the local tree comparison to the operator's independent local-repository verification; it does not claim that this web-only author independently inspected the local filesystem.

## 3. Exact missing binary inventory

### A. Ten office-document fixtures

All ten paths below are under `tests/fixtures/`. Their exact filenames were independently cross-checked against the live PR #90 generator script and its required-output loop.

1. `tests/fixtures/read-file-v087-sample.docx`
2. `tests/fixtures/read-file-v087-sample.pdf`
3. `tests/fixtures/read-file-v087-sample.xlsx`
4. `tests/fixtures/read-file-v087-scanned.pdf`
5. `tests/fixtures/read-file-v087-corrupt.pdf`
6. `tests/fixtures/read-file-v087-corrupt.docx`
7. `tests/fixtures/read-file-v087-corrupt.xlsx`
8. `tests/fixtures/read-file-v087-encrypted.pdf`
9. `tests/fixtures/read-file-v087-encrypted.docx`
10. `tests/fixtures/read-file-v087-encrypted.xlsx`

### B. Eight EventLog smoke screenshots

The screenshot names were cross-checked against the committed `summary.json` shot lists and the corresponding smoke documentation/source references on public `main`.

**v092b — three PNGs**
1. `docs/smoke-eventlog-v092b/01-eventlog-empty.png`
2. `docs/smoke-eventlog-v092b/02-eventlog-filled.png`
3. `docs/smoke-eventlog-v092b/03-eventlog-livetil.png`

**v093b — five PNGs**
4. `docs/smoke-eventlog-v093b/01-paging-first-page.png`
5. `docs/smoke-eventlog-v093b/02-paging-all-loaded.png`
6. `docs/smoke-eventlog-v093b/03-bot-switched.png`
7. `docs/smoke-eventlog-v093b/04-live-tail.png`
8. `docs/smoke-eventlog-v093b/05-after-resync.png`

The v092b filename `03-eventlog-livetil.png` is intentionally written exactly as present in the public smoke script and summary; do not silently “correct” its spelling.

**Inventory total: 10 office fixtures + 8 PNG screenshots = 18 binary files.** No other missing path is asserted by this Drift-26 inventory.

## 4. Root cause

The snapshot-push route used GitHub `push_files` with UTF-8 text file content. That route did not preserve binary file bytes. The result was a public snapshot whose source tree omitted the 18 binary files even though the operator-verified local `main` contained them.

This is a transport/serialization limitation in the snapshot-push path, not evidence that the local files were deleted, that the fixture generators were absent, or that the office reader libraries caused the original ENOENT errors.

The public base `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` is the current reference for public CI. The older remote identity `798d69ce` and the 2026-11-28 preflight manifest are historical and must not be used as the current source identity or as evidence that the 18 files were synchronized.

## 5. Immediate CI containment — PR #90

PR #90 is the selected immediate workaround for the ten missing office fixtures in Linux CI:

- It installs LibreOffice Writer and prepares an isolated Python 3.12 environment.
- It installs pinned generator dependencies: `openpyxl==3.1.5`, `Pillow==11.0.0`, `pikepdf==9.5.2`, and `msoffcrypto-tool==5.4.2`.
- It runs `tests/fixtures/gen-office-v087.py` before the Linux full suite.
- It checks that all ten expected office fixture outputs exist and are non-empty.

PR #90 does **not** restore the ten binary blobs to public `main`. It does **not** restore the eight EventLog PNG screenshots. It is a CI-time generation workaround for office tests only; it does not close Drift-26 or satisfy the durable source-reconciliation requirement.

PR #90 current live identity at this record's authoring:
- PR: #90, Open / Draft / unmerged.
- Head: `9ecf787e6ae97d522fec4550c4dbc498895ff6f3`.
- Base branch: `ci/install-linux-full-suite-tools-20261201`.
- Base commit: `c05a2b7831d507e1fc5587b9f3b37cc5cabf4a01`.

## 6. Interaction between PR #90 and PR #91

PR #91 consolidates the Linux-only authoritative full-suite matrix and the Linux host-tool installation originally proposed by #87 and #88. PR #90 currently depends on #88's branch because its workflow step is inserted after #88's Linux dependency-install step.

Live PR metadata at authoring:
- PR #88 head: `c05a2b7831d507e1fc5587b9f3b37cc5cabf4a01`, based on public `main`.
- PR #91 head: `221bde1ba6ea8d9a7abda6d7f3f416fcb12b9d69`, based on public `main`.
- PR #91 description explicitly supersedes #87 and #88; #87/#88 remain open until #91 lands and the maintainer closes them as superseded.

**Required #90 rebase plan if #91 lands first:**

1. Wait until #91 is actually merged into `main`; do not rebase #90 onto an unmerged draft branch as though it were authoritative.
2. Rebase the #90 topic branch onto the resulting `main` (which now contains #91's consolidated Linux host-tool setup and four-shard Linux full-suite workflow).
3. Replay only #90's own office-fixture generation change; do not reintroduce a duplicate copy of #88's system-tool setup or the old all-OS full-suite matrix.
4. Resolve the `.github/workflows/ci.yml` hunk so the office-fixture generation step runs on Linux after the required Linux host-tool/Python setup and before the Linux full-suite test command.
5. Preserve the three #90 files and its ten-file non-empty output checks; inspect the final diff against the new `main` and ensure it contains only the office-fixture generator addition and its guard.
6. Update #90's base to `main`, record the new exact base/head SHAs, and keep Draft + HOLD. Muse must independently verify the rebased workflow and run exact-head tests before any landing decision.

If #91 does not land, #90 remains stacked on #88 and must not be landed independently of that dependency. Do not close #87 or #88 before #91 lands.

## 7. Durable remediation for all 18 binaries

The durable fix is to restore the exact original binary bytes to the public repository through a binary-capable Git transport, using a dedicated topic branch and a normal pull request targeting `main`.

Acceptable implementation routes include:
- A real Git push of a branch containing the exact binary blobs, using an explicitly approved authenticated Git transport; or
- A GitHub Git-blob/tree workflow that uploads the original bytes as base64/binary blobs, creates a commit on a dedicated branch, and opens a PR.

The authoring session does not possess the 18 original binary byte streams and cannot reconstruct them faithfully from filenames or screenshots embedded in metadata. The operator must supply/provide access to the exact local blobs or an archive, plus explicit approval for the chosen binary transfer route. Do not generate substitute PNGs or office documents and present them as the original files.

**No direct commit or push to `main` is permitted.** The binary restoration must be a branch + PR, reviewed and merged through the normal owner-controlled process. No transfer is attempted by this document.

After the binary PR lands, independently verify:
1. All 18 paths exist on public `main`.
2. Each remote blob SHA matches the corresponding local blob SHA (preferred), or independently compare exact bytes and Git mode.
3. No other paths changed unexpectedly.
4. The resulting public tree is reconciled against the intended local tree, with any remaining differences explicitly explained.
5. The public `main` commit and tree SHAs are recorded in a new evidence update.

Until that verification is complete, Drift-26 remains **OPEN / HOLD**, even if PR #90 makes the office tests pass in CI.

## 8. Required gate order after this dossier correction

This document is a corrective evidence update for PR #67; it does not itself pass or land #67. The release path remains ordered:

1. **#67 — Snapshot Reconciliation:** accept the corrected source identity and 18-file discrepancy dossier; independently verify its static guard and exact-head evidence. Keep HOLD until its defined reconciliation criteria are satisfied.
2. **#68 — Immutable Release Candidate:** freeze one exact source commit/tree and canonical manifest only after source reconciliation; define immutable tag/manifest, mutation prohibition, provenance, and downstream SHA binding. No candidate may be frozen from an incomplete snapshot.
3. **#69 — Exact-SHA CI:** execute the required build, version checks, typecheck and authoritative test matrix against that exact immutable candidate SHA; retain complete per-job evidence and fail closed on mismatch, missing jobs, or incomplete results.
4. **S7 — Drift-26 actual-byte adjudication:** restore or explicitly disposition all 18 binary paths using original bytes; verify blob identities/tree reconciliation. PR #90's generator is not a substitute for this gate.
5. **#70 — Signing and notarization:** only after source/candidate/CI/Drift-26 acceptance; use real publisher identities and Developer ID credentials, produce and verify platform signatures, notarization and staple/Gatekeeper evidence.
6. **#71 — Update discovery and manual handoff:** verify release-feed discovery, trust boundaries, canonical manual handoff and the no-auto-install invariant.
7. **#72 — S4 post-artifact evidence intake:** bind actual signed artifacts to hashes, provenance and platform acceptance evidence; do not treat the contract as native acceptance.
8. **#75 — S8 native artifact acceptance:** perform platform-native acceptance against the exact downloaded artifacts and record results. This is not satisfied by a documentation template.
9. **#76 — S9 secure updater installation contract:** verify the secure updater-installation requirements and preserve the current no-auto-install boundary until native trust and byte-level checks are implemented and accepted.
10. **#62 — Final Go-Live Acceptance:** consolidate all predecessor evidence and obtain explicit release-owner GO. No inferred or automatic GO.

PR #91 is parallel CI containment, not a replacement for any release-gate slice. PRs #49–#66 remain outside this work and are not modified by this change.

## 9. Stop conditions and authorization

Keep the release gate **HOLD** if:
- The local full SHA or local blob evidence is unavailable when exact reconciliation is required.
- Any of the 18 expected binary paths is missing, has different bytes/blob identity, or has an unexpected Git mode.
- A proposed binary transfer lacks the original bytes or explicit owner approval.
- A direct-to-`main` write is proposed.
- PR #90 is treated as proof that the eight screenshot PNGs or the original ten office blobs have been restored.
- PR #90 is rebased without waiting for #91 to land, or its final diff reintroduces duplicate #88 changes.
- Candidate freeze, exact-SHA CI, signing, notarization, native acceptance, or production GO is proposed before its predecessors are accepted.

No binary push, branch merge, PR closure, signing, notarization, native acceptance, publication or production GO is authorized by this dossier.

## 10. Authoring and verification boundary

This corrective PR was authored through GitHub APIs only. The author read the live PR #67 dossier and guard, live PR #90 and #88 metadata/diff, PR #91 metadata, and the public smoke summaries/source references used to verify screenshot names. The local source counts, local short SHA, clean-tree state and exact 18-file local-vs-public comparison are operator-provided evidence; this author did not access the operator's local filesystem or original binary bytes.

No checkout, build, typecheck, test process, YAML parse, binary transfer, push, merge, signing, notarization, or native acceptance was performed by this author. Static source inspection is not test execution. Keep this work Open / Draft / HOLD.
