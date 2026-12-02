# Update Discovery & Manual Handoff — Acceptance Contract

Snapshot context: 2026-11-29 04:01 +07
Repository: openbot1/open-bot
Phase: Release Candidate & Go-Live Evidence — S4 pre-artifact evidence slice
Decision: **HOLD — no real release download, installation, or updater acceptance is claimed**

## 1. Purpose and boundary

This contract defines what the current desktop updater is allowed to do before a signed release artifact exists: discover published releases, report availability honestly, and hand the user off to the canonical GitHub Releases page for manual download.

This is a documentation/evidence contract only. It does not add updater functionality, change application code, download or install an artifact, sign or notarize a package, publish a release, or perform native acceptance. It does not claim that any release asset is currently published.

This is a pre-artifact evidence slice adjacent to S4, not S4 Native Acceptance itself. Native acceptance still requires the exact signed release artifacts and target-OS hosts.

## 2. Current implementation boundary

The current implementation and its existing documentation establish these constraints:

- `UpdateService.start()` performs a startup check and schedules periodic checks. The default periodic interval is six hours; manual checks are also supported.
- `stable` checks the GitHub Releases latest endpoint. `dogfood`, `nightly`, and `lab` select prerelease releases using their channel tag identifiers.
- A disabled updater environment flag returns a machine-readable disabled error and does not report an update as available.
- An intentionally unconfigured non-stable feed reports no available update without making a network request.
- Feed/network/metadata failures are fail-soft: report `checkFailed: true`, `available: false`, retain the error, and allow a later scheduled check to retry.
- The UI can open the official release page for manual download. The handoff must remain restricted to the canonical `github.com/openbot1/open-bot/releases/` destination.
- `quitAndInstallUpdate()` currently always returns `installed: false`. The application must not quit, replace itself, or report a successful installation as a result of that method.
- The release configuration deliberately does not publish electron-updater `latest*.yml` manifests. This application does not currently use electron-updater to download and install updates.

The code and documents listed in §8 are the implementation sources of truth. If this contract conflicts with them, stop and reconcile the discrepancy before changing code or accepting a release.

## 3. Feed discovery acceptance

For each check, record the trigger (`startup`, `periodic`, or `manual`), selected track, current version, check time, feed status, latest version/tag/URL when present, `available`, `checkFailed`, and sanitized error code/message.

Acceptance rules:

1. Stable discovery uses the canonical repository's GitHub Releases latest endpoint.
2. Prerelease discovery selects only the intended channel (`dogfood`, `nightly`, or `lab`) and does not treat a different channel as a match.
3. A candidate release must be published, not draft. A draft release is not a user-downloadable update.
4. Release and asset URLs must be canonical for this repository and tag. Redirects or custom endpoints outside the approved canonical destination fail closed.
5. The expected configured installer targets must be present with uploaded state, positive size, and syntactically valid SHA-256 digest metadata before the checker reports availability.
6. No matching release means `available: false`, `checkFailed: false`; it is not a feed failure.
7. Malformed data, invalid metadata, unexpected redirects, network/API errors, or mismatched release/asset identity mean `available: false`, `checkFailed: true`; the next scheduled check may retry.
8. An unconfigured non-stable feed is a deliberate no-network stub, not a successful network check.

## 4. Digest and trust boundary

A SHA-256 value returned as GitHub Releases API metadata is useful for comparing independently downloaded bytes with the metadata for that asset. It is not, by itself:

- a locally recomputed hash of the downloaded file;
- proof of Authenticode validity or approved Windows publisher identity;
- proof of macOS Developer ID signature validity, notarization, stapling, or Gatekeeper acceptance;
- proof of Linux desktop code-signing trust;
- proof of build provenance, source identity, or malware-free contents.

Never label a feed metadata digest as a signature or a native-platform acceptance result. For release acceptance, the exact artifact must be independently downloaded, hashed, bound to the approved candidate manifest, and passed through the platform-specific S3/S4 evidence procedures.

## 5. Manual handoff and no-install invariant

When an update is available, the user-facing action opens the official release page so the user can inspect and manually download the release.

- Only the approved canonical release-page URL is allowed; reject lookalike hosts, arbitrary schemes, credentials in URLs, and non-release paths.
- Opening a release page is not downloading, installing, verifying, or accepting an artifact.
- The application must not quit or replace its running files as a side effect of an availability result.
- `quitAndInstallUpdate()` must continue to return `installed: false` until a separately reviewed and tested download/verification/install implementation exists.
- A missing release, failed check, or disabled updater must never be represented as a successful update.
- Do not add an electron-updater feed, installer download, auto-install path, signature-verification shortcut, or self-update behavior under this documentation-only slice.

## 6. Required future dynamic evidence

This contract can be reviewed without a signed artifact because it defines the current discovery and manual-handoff boundary. The following are explicitly NOT RUN / BLOCKED until a release candidate and signed artifacts are available:

1. A real published stable release is discovered from a clean install and the displayed version/tag match the release metadata.
2. Each prerelease track discovers only its own channel; wrong-channel and draft releases are ignored.
3. Missing assets, wrong repository/tag URLs, invalid digest metadata, redirects, API errors, and disabled-feed cases fail closed.
4. The independently downloaded artifact's SHA-256 matches the approved manifest and the API metadata, with native signature/notarization verification performed separately.
5. Manual handoff opens only the canonical release page and never starts an implicit download or install.
6. Native installation, first-run, upgrade/data preservation, rollback, and OS trust checks pass on supported Windows, macOS, and Linux hosts.
7. No update path reports installed=true until a real, signed, independently verified installation has completed and the app's durable state has been checked.

Record candidate SHA, release tag, asset filename, OS/architecture, downloaded byte size and SHA-256, exact commands/actions, operator, UTC time, raw sanitized results, and independent reviewer. A mock feed or static guard cannot satisfy any real-release or native-host criterion.

## 7. Stop conditions

Keep HOLD if the release is draft/unpublished, the channel is ambiguous, an asset is missing, a URL is not canonical, a digest is malformed or mismatched, the feed redirects unexpectedly, the check fails, the manual handoff target is not the official release page, or the app reports/attempts an installation that did not happen.

Keep S4 Native Acceptance blocked until the signed artifacts from S3 exist and are independently verified. Keep operational/security sign-off and release-owner GO blocked until S4 has complete native evidence.

## 8. Source documents and code references

- `apps/desktop/src/main/updateService.ts` — startup/periodic/manual checks, fail-soft behavior, no-feed behavior, and the `installed: false` invariant.
- `docs/update-tracks.md` — tracks, feed discovery, metadata limits, and manual-download behavior.
- `docs/RELEASING.md` — GitHub Releases publishing, signing/notarization procedures, and the explicit no-auto-install boundary.
- `docs/TESTING.md` — test evidence boundaries and current updater limitation.
- `docs/ops/CLEAN-INSTALL-FIRST-RUN-VERIFICATION.md` — future native clean-install acceptance.
- `docs/ops/UPGRADE-DATA-PRESERVATION-VERIFICATION.md` — future upgrade/data-preservation acceptance.

## 9. Current disposition

**HOLD — PRE-ARTIFACT DOCUMENTATION ONLY; NO RELEASE DISCOVERY, DOWNLOAD, INSTALL, OR NATIVE TEST IS CLAIMED.**

This slice is independent of signed artifacts for documentation review only. It does not replace S3 signing/notarization or S4 native acceptance. It introduces no application behavior and does not unblock Drift-26, candidate freeze, exact-SHA CI, signing, or release-owner GO.

## 10. Authoring and verification boundary

This PR adds only this contract and its static Node documentation guard. No test process, build, CI dispatch, release creation, artifact download, signature verification, notarization, stapling, installation, native host test, or production GO was performed by this author. Static source comparison is not test execution. Keep this PR Open/Draft/HOLD.
