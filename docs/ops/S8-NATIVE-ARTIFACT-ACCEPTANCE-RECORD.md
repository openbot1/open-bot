# S8 Native Artifact Acceptance Record

Snapshot context: 2026-11-29 14:01 +07
Repository: openbot1/open-bot
Phase: Native artifact acceptance evidence
Disposition: **HOLD — template and static contract only; no artifact is accepted**

## 1. Purpose and boundary

This record defines the per-candidate, per-platform evidence required before a release artifact can be accepted for native installation and upgrade. It is an evidence template, not a test result, release approval, or substitute for S3 signing and S4 evidence intake.

This documentation slice does not build, download, sign, notarize, install, execute, publish, or approve binaries. A completed form, static guard, CI result, checksum, mock installer, or source-level test is not native acceptance.

## 2. Candidate identity — required before execution

| Field | Recorded value |
|---|---|
| Repository | openbot1/open-bot |
| Release version and tag | NOT RECORDED |
| Full source commit SHA | NOT RECORDED |
| Immutable candidate / manifest SHA | NOT RECORDED |
| Candidate manifest reference | NOT RECORDED |
| Release owner and approval reference | NOT RECORDED |
| Evidence packet ID and capture timestamp (timezone) | NOT RECORDED |

All evidence in one packet must refer to the same immutable candidate. A tag that moves, a missing full SHA, or evidence from mixed candidates is a STOP condition.

## 3. Artifact inventory — one row per exact file

| Platform / architecture | Artifact filename | Byte size | SHA-256 from downloaded bytes | Release asset URL | Candidate binding |
|---|---|---:|---|---|---|
| Windows x64 / NSIS | NOT PROVIDED | NOT RECORDED | NOT RECORDED | NOT RECORDED | NOT VERIFIED |
| macOS arm64 / DMG | NOT PROVIDED | NOT RECORDED | NOT RECORDED | NOT RECORDED | NOT VERIFIED |
| macOS x64 / DMG | NOT PROVIDED | NOT RECORDED | NOT RECORDED | NOT RECORDED | NOT VERIFIED |
| Linux x64 / AppImage | NOT PROVIDED | NOT RECORDED | NOT RECORDED | NOT RECORDED | NOT VERIFIED |

Add a separate row for every additional supported architecture or installer. Compute SHA-256 independently from the exact downloaded bytes. An API-provided digest is a comparison value, not proof of signature authenticity.

## 4. Native verification matrix

Record each platform separately. Do not infer one platform's result from another platform, and do not infer one architecture's result from another.

### Windows x64

- Native host OS/build and architecture: NOT RUN
- Exact installer filename and SHA-256: NOT RECORDED
- Authenticode status and full verifier output: NOT RUN
- Expected publisher identity, certificate subject/thumbprint and chain result: NOT VERIFIED
- Clean install and first launch: NOT RUN
- Upgrade from the previous supported version: NOT RUN
- User-data preservation / migration: NOT RUN
- Runtime and uninstall/recovery checks: NOT RUN
- Operator, independent reviewer, timestamps and sanitized evidence URI: NOT RECORDED

### macOS arm64 and x64

- Native host macOS version/build and architecture: NOT RUN
- Exact DMG filename and SHA-256: NOT RECORDED
- Container verification and nested code-signature result: NOT RUN
- Developer ID identity and certificate-chain result: NOT VERIFIED
- Notarization submission ID, status and log reference: NOT RECORDED
- Stapler validation target and result: NOT RUN
- Gatekeeper assessment result: NOT RUN
- Clean install, first launch, upgrade and data-preservation scenarios: NOT RUN
- Operator, independent reviewer, timestamps and sanitized evidence URI: NOT RECORDED

### Linux x64

- Native host distribution/version and architecture: NOT RUN
- Exact AppImage filename and SHA-256: NOT RECORDED
- Signature status: NOT CONFIGURED BY CURRENT RELEASE PROCEDURE
- Unsigned-artifact risk acknowledgement and release-owner decision: NOT RECORDED
- Clean install, first launch, upgrade and runtime scenarios: NOT RUN
- Operator, independent reviewer, timestamps and sanitized evidence URI: NOT RECORDED

The current release procedure does not GPG-sign the Linux AppImage. Do not label it signed or treat a checksum as a digital signature. Any exception or unsigned acceptance requires an explicit release-owner decision and documented risk; absent that decision the result remains BLOCKED.

## 5. Scenario evidence — bind every run to exact bytes

For each applicable scenario, record:

- Scenario ID and expected behavior.
- Full candidate SHA, artifact filename, platform/architecture and independently computed artifact SHA-256.
- Native OS/build, device or runner identity, preconditions and test environment.
- Exact commands/actions, start/end timestamps and exit code or observed result.
- Sanitized logs, screenshots and controlled evidence URI.
- Operator and independent reviewer.
- Result: PASS, FAIL, BLOCKED, NOT RUN, or NOT APPLICABLE with explicit release-owner approval.

Required scenarios include clean install and first launch, update discovery/manual handoff to the canonical release page, upgrade from the previous supported version, user-data preservation, runtime/lifecycle behavior, and rollback or forward-fix recovery where supported.

A scenario is PASS only when it ran on the exact recorded artifact and every acceptance criterion was met. A unit test, mocked feed, static guard, CI workflow, API metadata response, or different build is not a native scenario.

## 6. Evidence integrity and stop conditions

STOP and keep HOLD if any of the following applies:

- Candidate SHA, tag, manifest, artifact digest, platform, or architecture does not match across evidence.
- Artifact bytes, size, canonical origin, or independently recomputed SHA-256 are missing.
- Required signature, publisher identity, certificate chain, notarization, stapling, Gatekeeper, or approved unsigned-risk decision is absent or fails.
- Native host coverage or a required scenario is missing, skipped without approved rationale, or executed against different bytes.
- Raw evidence is unavailable, sanitized evidence is incomplete, or independent review is missing.
- An exception lacks a named owner, rationale, expiry/review date, compensating control, and release-owner approval.

Queued, pending, cancelled, skipped, partial, stale-SHA, unsigned, or unreviewed evidence is never PASS. Preserve failed attempts and retries; a later retry does not erase an earlier failure.

## 7. Result vocabulary and final disposition

- **PASS:** exact artifact and candidate were verified; all required native scenarios and trust checks passed; evidence is complete and independently reviewed.
- **FAIL:** an executed acceptance or trust check failed.
- **BLOCKED:** required artifact, native host, authorization, trust service, or prerequisite is unavailable.
- **NOT RUN:** no execution evidence exists.
- **NOT APPLICABLE:** the release owner explicitly approved the scoped exclusion with rationale.

Final candidate disposition: **HOLD — NOT ACCEPTED**.
Release owner decision/reference: NOT RECORDED.
Independent reviewer decision/reference: NOT RECORDED.
Publication authorization: NOT GRANTED.

## 8. Relationship to existing gates

S8 consumes the immutable candidate and platform artifacts produced by the earlier release gates. It does not resolve Snapshot Reconciliation, Drift-26 binary intake, immutable candidate freeze, exact-SHA CI, or S3 signing/notarization prerequisites. S4 remains the post-artifact evidence-intake and adjudication contract.

The current updater remains discovery plus manual handoff. This record does not implement automatic download, signature verification during update, installation, rollback, or self-update.

See `docs/RELEASING.md` for platform-specific commands and the existing release procedure. The current procedure requires Developer ID signing and Apple notarization for macOS, Authenticode for Windows, and explicitly documents that Linux AppImage is not GPG-signed.

## 9. Authoring and verification boundary

This slice adds only this record template and a static Node documentation guard. The guard checks required wording and stop-state markers; it does not execute native tests, inspect binary bytes, verify signatures, prove notarization, validate provenance, or approve a release.

**Current result: NOT RUN / BLOCKED. Keep the candidate and GitHub Release in draft/HOLD until exact artifacts, native evidence, independent review, and release-owner approval exist.**
