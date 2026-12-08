# S9 Secure Updater Installation Contract

Snapshot context: 2026-11-30 14:01 +07
Repository: openbot1/open-bot
Phase: Secure updater installation design and acceptance boundary
Disposition: **HOLD — contract only; self-install remains unimplemented**

## 1. Purpose and non-goals

This contract defines the security invariants and evidence required before open-bot may download and install a desktop update. It is a design/acceptance slice, not an updater implementation or a release authorization.

The current updater performs release discovery and manual handoff. `UpdateService.quitAndInstallUpdate()` remains a non-installing operation until the secure installation path is implemented and accepted. This slice does not download installers, execute installers, replace application files, change the updater runtime, or claim end-to-end update support.

Do not bypass this boundary by treating a release URL, GitHub API digest, HTTPS transport, static guard, or CI result as proof that an installer is trusted.

## 2. Current repository trust boundary

The existing core release metadata verifier validates the canonical repository/tag/release URL, uploaded installer names, positive sizes, supported platforms, and GitHub-provided SHA-256 metadata. That is a feed-to-metadata consistency check only.

It does **not** download artifact bytes, independently recompute SHA-256, verify Authenticode, verify macOS code signatures/notarization/Gatekeeper, prove publisher identity, or establish provenance. A digest returned by the same GitHub API response is not an independent trust anchor.

The existing release procedure requires Developer ID signing and Apple notarization for macOS and Authenticode for Windows. The current Linux AppImage is not GPG-signed. The updater must not silently treat Linux checksum metadata as a signature.

## 3. Required trust sequence

The implementation must enforce this order for one immutable release candidate:

1. Resolve the selected update track to the canonical `openbot1/open-bot` release endpoint. Reject noncanonical origins, unexpected redirects, malformed tags, draft releases, and channel mismatches.
2. Bind the release tag, full source/candidate SHA, target platform/architecture, asset filename, byte size, and expected digest to one immutable candidate record.
3. Download the exact selected asset to a newly created private staging location. Do not execute or open the file while downloading.
4. Enforce a configured maximum size and stream byte count. Abort on overrun, truncation, timeout, cancellation, or content-length mismatch.
5. Compute SHA-256 from the bytes actually written to staging and compare it with the independently approved candidate digest. Never compare only two values copied from the same API response.
6. Verify the platform-native signature and expected publisher identity on the staged bytes:
   - Windows: Authenticode status must be Valid and signer subject/thumbprint must match the release identity approved by the maintainer.
   - macOS: verify Developer ID identity, code signature, notarization acceptance, stapled ticket and Gatekeeper assessment for the exact distribution item.
   - Linux: current AppImage signing is not configured. Installation must remain disabled unless a future approved trust mechanism and explicit release-owner policy establish authenticity. SHA-256 alone is insufficient.
7. Re-check the staged file identity, size and digest immediately before invoking the installer to prevent path substitution or time-of-check/time-of-use drift.
8. Invoke only the platform-specific, explicitly approved installer flow with argument arrays (never shell interpolation), least privilege, and a bounded timeout. Do not execute a file from an untrusted or user-writable path.
9. Record a sanitized audit result bound to candidate SHA, asset digest, platform/architecture, verifier identity/version, outcome and timestamps. Never record secrets or certificate private material.

Any failed, unavailable, skipped, stale, or ambiguous trust check must fail closed: do not install and do not report success.

## 4. Staging and filesystem safety

The implementation must:

- Create a unique staging directory with restrictive permissions under an application-controlled location.
- Use a fixed, validated basename; reject path separators, traversal segments, device names, alternate data streams, and unexpected extensions.
- Avoid following attacker-controlled symlinks or reparse points. Verify the resolved parent and final file identity before use.
- Create files exclusively; do not overwrite an existing file or follow an existing path.
- Keep partial downloads non-executable and delete them on failure/cancellation.
- Re-open and re-hash the staged file immediately before launch; reject any size, inode/file-identity, or digest change.
- Keep staging separate from the running application directory and user-data directory.
- Apply bounded disk-space, network, and execution limits; do not leak access tokens in URLs, logs, process arguments, or error strings.

## 5. Platform install policy

### Windows

Use the platform's Authenticode verifier against the exact staged NSIS installer. Require `Status = Valid`, a trusted certificate chain, and an exact approved publisher identity (subject and thumbprint or an equivalently pinned identity policy). A generic Valid result from an unexpected publisher is a rejection.

The installer must run with an explicit argument list and documented elevation policy. Record its exit code and resulting application version. Do not interpret process launch or a zero exit code alone as proof that the new application is healthy.

### macOS

Verify the exact staged DMG and nested application bundle using the native signing and Gatekeeper tools. Require the expected Developer ID Team ID, accepted notarization result, valid stapled ticket on the distribution item actually shipped, and successful Gatekeeper assessment.

Do not accept a different architecture, a rebuilt bundle, or a signature result from a different file. Record the notarization submission and native verifier outputs in sanitized evidence.

### Linux

The current release procedure explicitly states that AppImage is not GPG-signed. The updater must not install Linux AppImage artifacts based only on a SHA-256 digest or GitHub metadata. Keep automatic installation disabled for Linux until an approved signing/provenance mechanism is implemented and independently verified.

## 6. Install lifecycle and recovery

The updater state machine must distinguish at least:

- `DISCOVERED`: release metadata found; no asset trusted yet.
- `DOWNLOADING`: exact asset is being staged; not executable.
- `VERIFYING_BYTES`: staged byte count and independently computed digest are checked.
- `VERIFYING_PUBLISHER`: platform signature and publisher identity are checked.
- `READY_TO_INSTALL`: all trust checks passed for the immutable candidate.
- `INSTALLING`: approved installer flow is running.
- `INSTALLED_PENDING_RESTART`: installer reports completion; app health/version not yet confirmed.
- `ACCEPTED`: post-install version and startup checks confirm the intended candidate.
- `FAILED` / `CANCELLED`: no success reported; staging cleanup and recovery policy applied.

The implementation must not claim `installed: true` before post-install acceptance. Preserve user data and settings. Define and test rollback or forward-fix behavior for interrupted installation, failed startup, downgrade attempts, disk-full conditions, and installer exit failures. Never delete the previous working installation before the replacement has passed the platform's supported recovery boundary.

## 7. Concurrency, downgrade and policy controls

- Permit only one installation transaction per application instance and candidate.
- Make cancellation safe before installer launch; once a native installer begins, report its actual state rather than pretending cancellation rolled it back.
- Reject downgrade unless a separately approved recovery policy explicitly permits it.
- Apply `update_required` and `min_client_version` only from a trusted, authenticated policy source bound to the same candidate; do not invent server policy fields.
- Respect the user's selected track and never silently cross stable/prerelease channels.
- Ensure retry is idempotent and cannot launch a second installer for the same transaction.
- Do not install when update checks are disabled by `OPEN_BOT_DISABLE_UPDATE`.

## 8. Required tests and evidence before implementation can be accepted

Unit tests must cover canonical origin and redirect rejection, tag/channel binding, size limits, partial download cleanup, digest mismatch, malformed metadata, path traversal, symlink/reparse-point rejection, staged-file replacement, publisher mismatch, invalid/missing signatures, timeout, cancellation, duplicate install prevention, downgrade rejection, and truthful state transitions.

Integration tests must use controlled test artifacts and injected verifier/installer adapters. They must prove that no installer is invoked unless byte and publisher verification both pass. Mocks may validate orchestration but cannot establish native signature acceptance.

Native acceptance must run against the exact release candidate on each supported OS/architecture. Record the exact artifact SHA-256, native verifier output, publisher identity, installer exit code, installed version, startup result, user-data preservation, and recovery outcome. A different build or a mocked installer is not equivalent.

## 9. Explicit blockers and stop conditions

Keep installation disabled and the release on HOLD while any of these is true:

- No immutable candidate manifest and independently approved artifact digest exist.
- S7 Drift-26 remains unresolved, including the missing bytes for the 18 binary files in groups A/B or a documented evidence-backed include/exclude decision.
- The exact platform artifact is unavailable or does not match the candidate.
- Windows publisher identity, macOS Developer ID/notarization/Gatekeeper evidence, or an approved Linux trust mechanism is missing.
- Native host acceptance, rollback/recovery evidence, or independent review is missing.
- The implementation cannot prove safe staging, TOCTOU resistance, least-privilege invocation, or truthful post-install state.

Queued CI, cancelled jobs, static documentation checks, API metadata digests, and unsigned packages are never installation PASS.

## 10. Slice boundary and next work

This S9 slice contributes the security contract and a static documentation regression guard only. It does not implement self-install. The next implementation slice must be separately scoped after the release candidate, S7 evidence, platform trust identities and native acceptance prerequisites are available.

Current disposition: **HOLD — manual download remains the only supported updater handoff; automatic installation is NOT IMPLEMENTED.**
