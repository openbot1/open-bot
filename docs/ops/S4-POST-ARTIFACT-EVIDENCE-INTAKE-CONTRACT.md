# S4 Post-Artifact Evidence Intake & Adjudication Contract

Snapshot context: 2026-11-29 06:01 +07
Repository: openbot1/open-bot
Phase: Release Candidate & Go-Live Evidence — S4 evidence-intake preparation
Decision: **HOLD — no signed artifact or native acceptance is claimed**

## 1. Purpose and boundary

This contract defines how a future S4 evidence packet is admitted, bound to one immutable release candidate, independently reviewed, and adjudicated after S3 has produced signed/notarized release artifacts.

This is a documentation and static-contract slice that can be reviewed before those artifacts exist. It does not create, sign, notarize, download, install, execute, or approve any artifact. It does not perform S4 Native Acceptance and does not replace the existing update-discovery/manual-handoff contract.

**S4 Native Acceptance remains BLOCKED until the exact S3 artifacts exist and their signatures, provenance, and hashes have been independently verified.** A completed evidence template, CI run, static guard, or unsigned package is not a substitute.

## 2. Evidence packet identity

Every evidence packet must identify one immutable candidate and must not mix results from different candidates.

Required identity fields:

- Repository and release version/tag.
- Full source commit SHA and the corresponding immutable candidate/snapshot SHA.
- Build workflow URL, workflow run ID, job IDs, exact head SHA, conclusion, and completion timestamp.
- Artifact filename, package type, target OS/architecture, byte size, download source, and independently recomputed SHA-256.
- S3 signing/notarization record identifiers and the verifier output that binds each artifact to its expected publisher/team identity.
- Provenance/attestation reference, subject digest, source revision, builder identity, and verification result.
- Evidence capture timestamp with timezone, operator, independent reviewer, and evidence location.

The candidate SHA, tag, artifact digest, platform identity, and provenance subject must agree across the manifest, CI record, signing record, download record, and native test packet. Any mismatch is a STOP condition.

## 3. Chain of custody and artifact intake

For each artifact, preserve the original release URL and the exact asset name before downloading. Record redirects and final origin; reject a lookalike host or an unexpected repository, tag, or asset path.

After download:

1. Record the downloader, host, timestamp, source URL, final URL, and byte count.
2. Compute SHA-256 from the downloaded bytes using an independently invoked local tool.
3. Compare the computed digest with the immutable candidate manifest and the release metadata digest; retain all values, not only a boolean.
4. Verify the detached signature or platform-native signing record using the approved platform tooling and expected publisher identity.
5. Verify provenance/attestation subject digest and source revision against the same candidate.
6. Store the artifact and sanitized raw verifier output in the controlled evidence location; record access restrictions and retention owner.

A release API digest is a comparison value, not a signature. A valid signature alone does not prove source provenance, and provenance alone does not prove that the downloaded bytes are the approved signed artifact.

## 4. Platform-specific verification evidence

The packet must contain a separate, independently reviewable result for every supported release artifact and target architecture.

- **Windows:** Authenticode verification output, expected publisher identity, certificate chain and timestamp status, artifact SHA-256, and the exact Windows build/architecture used for native install and upgrade checks.
- **macOS:** Developer ID signature verification, notarization result, stapling status, Gatekeeper assessment, artifact SHA-256, and exact macOS version/architecture.
- **Linux:** approved signing/provenance verification for the published package, artifact SHA-256, distribution/version/architecture, and the exact verification commands and outputs.

Do not infer one platform's trust result from another platform. Do not infer ARM64 acceptance from an x64 run. A missing platform packet is BLOCKED, not PASS.

## 5. Native acceptance evidence binding

Each native scenario must reference the exact artifact digest and candidate SHA it exercised.

Required scenarios, where applicable to the supported platform matrix:

- Clean install and first launch.
- Update discovery and manual handoff to the canonical release page.
- Upgrade from the previous supported version.
- User-data preservation and migration correctness.
- Signature, notarization, Gatekeeper, or package trust enforcement.
- Rollback or forward-fix rehearsal and recovery verification.
- Runtime/lifecycle checks after install and upgrade.

For every scenario, record exact OS/build/architecture, device or runner identity, preconditions, commands/actions, start/end time, exit code or observed result, sanitized logs/screenshots, operator, and independent reviewer.

A mock feed, simulated installer, unit test, static documentation guard, or API metadata response cannot satisfy a native scenario.

## 6. Result vocabulary and adjudication

Use only these result states:

- **PASS:** the required procedure ran on the exact recorded artifact and all observable acceptance criteria were met.
- **FAIL:** the procedure ran and one or more acceptance criteria were not met.
- **BLOCKED:** a required artifact, host, authorization, service, or prerequisite was unavailable.
- **NOT RUN:** no execution evidence exists.
- **NOT APPLICABLE:** the release owner explicitly approved the exclusion with rationale and scope.

Queued, pending, cancelled, skipped, partial, stale-SHA, unsigned, or unreviewed evidence is never PASS. A retry does not erase an earlier failure; preserve both attempts and record the final disposition and rationale.

The independent reviewer must verify source SHA, artifact digest, platform identity, provenance binding, raw evidence, and result classification. The release owner alone decides whether an exception is acceptable; the reviewer cannot silently waive a failed or missing gate.

## 7. Stop conditions

Keep HOLD and stop adjudication if any of the following occurs:

- Candidate SHA, release tag, artifact digest, or provenance subject differs across records.
- Artifact origin is unexpected, asset bytes cannot be independently hashed, or the download is incomplete.
- Signature, publisher identity, certificate chain, notarization, stapling, Gatekeeper, or provenance verification fails or is unavailable.
- Required OS/architecture coverage is missing or evidence was collected on a different candidate.
- A native scenario fails, has unexplained skips, or lacks raw evidence and independent review.
- An exception has no named owner, rationale, expiry/review date, and release-owner approval.

Do not convert BLOCKED or NOT RUN into PASS because a later stage is planned, because a static guard passes, or because another platform passed.

## 8. Evidence index and retention

Maintain one index mapping each gate to its immutable evidence location:

| Evidence class | Minimum retained record |
|---|---|
| Candidate identity | Full source/candidate SHA, tag, version, manifest |
| CI/build | Workflow/run/job IDs, exact SHA, URLs, conclusions, timestamps |
| Artifact intake | Original/final URL, filename, byte count, SHA-256, downloader |
| Signing/trust | Platform verifier output, publisher identity, certificate/notarization details |
| Provenance | Attestation reference, subject digest, source revision, builder identity |
| Native acceptance | OS/build/architecture, scenario, raw result, operator/reviewer |
| Exceptions | Failure history, risk, owner, expiry, compensating control, approval |
| Retention | Evidence URI, access controls, retention period, accountable owner |

Never store signing secrets, private keys, access tokens, unredacted personal data, or unrestricted raw credential-bearing logs in the packet. Preserve sanitized evidence and a controlled reference to restricted originals where required.

## 9. Relationship to existing release gates

This contract is downstream of S3 artifact production and upstream of S4 native acceptance adjudication. It does not unblock the snapshot push, Drift-26 binary intake, immutable candidate freeze, exact-SHA CI, signing/notarization, or native host availability.

The updater's manual-handoff and no-auto-install boundaries remain governed by `docs/ops/UPDATE-DISCOVERY-MANUAL-HANDOFF-ACCEPTANCE.md`. Release artifact publication and platform signing remain governed by `docs/RELEASING.md`. Existing clean-install and upgrade procedures remain the scenario sources of truth.

## 10. Current disposition

**HOLD — PRE-ARTIFACT CONTRACT ONLY. S4 NATIVE ACCEPTANCE IS BLOCKED.**

No signed/notarized artifact was available to this author for verification. No artifact was downloaded, hashed, installed, or executed. No native platform test, signing, notarization, CI dispatch, build, full-suite run, or release-owner GO was performed.

## 11. Authoring and verification boundary

This slice adds only this evidence-intake contract and its static Node documentation guard. The guard checks required contract language; it does not validate a real artifact, signature, attestation, installer, host, or release decision. Keep the PR Open/Draft/HOLD until independent review and the real S3/S4 evidence exists.
