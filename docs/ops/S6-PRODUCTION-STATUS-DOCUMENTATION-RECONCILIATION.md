# S6 — Production Status Documentation Reconciliation

Snapshot: 2026-11-29, cycle 10:01 +07 (GitHub read-back at 10:08 +07)
Repository: openbot1/open-bot
S6 base: S5 PR #73 head `ec49c8e7d580bd7720a33b57b2119ea2b2e39622`
Disposition: **HOLD — documentation reconciliation only**

## 1. Purpose

S6 reconciles the repository's public-facing production snapshot and verification guidance after the earlier README/TESTING status blocks became stale. The previous active text described a 24 November local snapshot (`e38671d9`) and remote main (`f17b8675`), as well as superseded PR #34–#36 queue details. This slice replaces those active summaries with a timestamped local/remote split and preserves older test history only where it is explicitly marked historical.

## 2. Source-of-truth split

The documentation must keep two different evidence classes separate:

- **GitHub remote (live read-back):** during this cycle, the branch read-back showed `refs/heads/main` at full SHA `05f38baeab3af91d6db30f14f2026d93dfa6e9ab`. The GitHub Releases API returned an empty release list at the time of the same check.
- **Local maintainer state:** the maintainer reports local main `5ee33a1c`, with PR #45/#46/#47 landed locally. The reported full-suite result on that exact local SHA is 13,153 total / 13,150 passed / 0 failed / 3 skipped, `SUITE_EXIT=0`, command `xvfb-run -a npm test`. The PR author did not independently execute this local suite.

Never infer that local main is present on remote main. Never present maintainer-reported local output as GitHub Actions CI, and never describe skipped tests as passed.

## 3. Files in scope

- `README.md`: Vietnamese production status and English version/hardening snapshot are updated to the 29 November source-of-truth split, updater boundary, platform signing boundary, and release-gate order.
- `docs/TESTING.md`: active snapshot section is updated; old 24 November queue and test-count claims are removed from the active summary. Older test history remains below its existing historical-only heading.
- `docs/ops/S6-PRODUCTION-STATUS-DOCUMENTATION-RECONCILIATION.md`: this contract.
- `tests/s6-production-status-docs-v1.test.mjs`: static documentation regression guard.

No change is made to `docs/RELEASING.md`, `docs/ROADMAP.md`, application source, workflow files, release assets, signing credentials, or updater implementation.

## 4. Current release and updater boundaries

The live GitHub Releases API returned no releases during the cycle check. The existing release procedure remains the technical source for platform behavior:

- Linux x64 AppImage: not GPG-signed by the current configuration.
- macOS arm64/x64 DMG: Developer ID code signing and Apple notarization are required.
- Windows x64 NSIS: Authenticode code signing is required.
- The updater discovers releases and opens the official release page for manual download. It does not download, verify, or install updates in-app.

A packaging target, configured signing requirement, source build, or documentation guard is not evidence that a release artifact was created, signed, notarized, installed, or accepted on a native OS.

## 5. Release-gate ordering represented in the active docs

The agreed order is:

1. #67 — Snapshot Reconciliation.
2. #68 — Immutable Release Candidate.
3. #69 — Exact-SHA CI.
4. #70 — Signing & Notarization Acceptance.
5. #71 — Update Discovery & Manual Handoff.
6. #72 — S4 Post-Artifact Evidence Intake.
7. #62 — final go-live acceptance dossier, update 11, last in this chain.

PR #73 is the separate S5 Hash-Only Production Snapshot Manifest contract, based directly on remote main `05f38bae`. It does not replace or reorder the predecessor gates above. The release-gate PRs remain Open/Draft/HOLD until their exact prerequisites and evidence are accepted.

## 6. Acceptance criteria

- The README and TESTING active snapshot sections identify the capture date/time.
- Local maintainer-reported state and remote GitHub-read-back state are separately labeled.
- The full-suite totals, pass/fail/skip counts, command, exit status, and exact local SHA are reproduced without converting local evidence into CI evidence.
- The stale 24 November snapshot values and superseded #34–#36 queue claims no longer appear in the active README/TESTING summaries.
- The updater's manual-download-only boundary and platform-specific signing requirements agree with `docs/RELEASING.md`.
- The release-gate PR order and independent S5 status are stated without implying that any Draft PR has landed.
- Historical TESTING entries remain explicitly historical and are not presented as current evidence.
- The static guard checks documentation content only; it is not represented as executed unless a real runner result is available.

## 7. Explicit non-goals and HOLD

This PR does not push or land local main, update any snapshot approval card, close or merge another PR, run the full suite, dispatch CI, build installers, create a release, access signing credentials, sign/notarize artifacts, perform native acceptance, or authorize production GO.

Keep this PR Open/Draft/HOLD. Re-read remote and local evidence before the next production cycle because snapshot identities and CI verdicts can change independently of documentation.
