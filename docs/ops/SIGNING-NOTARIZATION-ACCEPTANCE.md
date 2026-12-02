# Signing & Notarization — Acceptance Contract

Snapshot context: 2026-11-29 02:01 +07
Repository: openbot1/open-bot
Phase: Release Candidate & Go-Live Evidence — S3
Decision: **HOLD — signing and notarization are not authorized or performed by this contract**

## 1. Purpose and boundary

This contract defines the evidence and acceptance rules for signing and notarizing release artifacts after source reconciliation, immutable candidate freeze, exact-SHA CI, and Drift-26 adjudication have all been accepted. It is a documentation and evidence contract only.

This slice does not sign files, access credentials, dispatch workflows, create a release, upload artifacts, notarize a build, staple a ticket, or authorize publication. It does not assert that any candidate or artifact currently exists.

The contract complements, and does not replace, the platform procedures already maintained in:
- `docs/WINDOWS-AUTHENTICODE-VERIFICATION.md`
- `docs/LINUX-APPIMAGE-SIGNING.md`
- `docs/RELEASING.md`

Those procedures remain authoritative for platform-specific commands and configuration. If this contract conflicts with a platform procedure or the approved release policy, stop and resolve the discrepancy before execution.

## 2. Mandatory predecessor gates

S3 execution is blocked until every predecessor below is accepted for one candidate:

1. **Snapshot reconciliation:** local and remote source identity, full commit SHA, tree SHA, path/blob/mode manifest, and included PR lineage are reconciled. The final source snapshot is read back from GitHub.
2. **Immutable RC:** an authorized freeze records the full source SHA, tree SHA, version, immutable ref, canonical manifest path and SHA-256, dependency identities, build inputs, and release-owner freeze approval.
3. **Exact-SHA CI:** all mandatory build, version, typecheck, and OS test jobs complete with accepted PASS conclusions against that exact full candidate SHA and manifest.
4. **Drift-26 adjudication:** all 26 paths are resolved as one complete adjudication, including the 10 office fixtures, 8 EventLog evidence images, and 8 executable-mode corrections. No partial omission is accepted. The adjudication result and resulting candidate identity are reviewed and recorded.

The required sequence is Snapshot Reconciliation → Immutable RC → Exact-SHA CI → Drift-26 adjudication → Signing & notarization. A pending push, an unresolved Drift-26 payload, a stale PR base, a queued check, or a local-only result blocks S3 execution.

The signing contract may be reviewed as documentation before those gates finish. That review does not authorize any signing operation and does not make this slice land-ready.

## 3. Candidate and artifact binding

Before signing, create one signing run record tied to the accepted immutable candidate. Record:

| Identity | Required evidence |
|---|---|
| Source | Repository, full 40-character source commit SHA, full Git tree SHA, immutable candidate ref |
| Freeze | Canonical manifest path, manifest SHA-256, release-owner freeze approval |
| CI | Exact-SHA CI run IDs and accepted aggregate verdict |
| Drift-26 | Complete 26-path adjudication reference and accepted disposition |
| Build | Build workflow/run IDs, OS/architecture, toolchain versions and build provenance |
| Artifact | Exact filename, package format, target OS/architecture, byte size and SHA-256 |
| Authorization | Release-owner authorization for the exact candidate and artifact set |

Every artifact must be attributable to the same frozen source SHA and approved manifest. Record the artifact SHA-256 before signing, then independently compute SHA-256 from the final downloaded signed artifact. The signed output must match the expected signing semantics for that platform; any byte-changing signature or packaging step must produce a separately named output and a new recorded digest.

Never infer source identity from a filename, version string, branch name, release tag alone, workflow badge, or asset upload timestamp. Never sign an artifact rebuilt from another commit, changed dependency set, changed workflow, or changed toolchain without creating and approving a new candidate identity.

## 4. Windows — Authenticode

For the exact final Windows x64 NSIS installer:

1. Confirm the artifact filename, byte size, SHA-256, source SHA, and candidate manifest identity.
2. Obtain the expected publisher certificate thumbprint from an independently approved release identity record, not from the installer.
3. Verify the final installer with PowerShell `Get-AuthenticodeSignature`; require `Status = Valid`, a signer certificate, and an exact match to the approved thumbprint.
4. Verify with SignTool using the Default Authentication Verification Policy and all embedded signatures; require exit code 0.
5. Apply the approved timestamp policy. If a timestamp is mandatory, verify its presence and retain the timestamp certificate evidence.
6. Independently download the uploaded installer and reconcile its SHA-256 and byte size with the approved artifact record and release asset metadata.

Keep HOLD for an invalid signature, missing signer, unapproved thumbprint, failed or warning SignTool result, missing required timestamp, chain/revocation uncertainty, or any byte/source mismatch. Follow `docs/WINDOWS-AUTHENTICODE-VERIFICATION.md` for the full operator procedure.

## 5. macOS — Developer ID signing and notarization

For each supported macOS architecture and final DMG/application payload:

1. Confirm the exact candidate SHA, manifest digest, artifact name, architecture, byte size, and pre-signing digest.
2. Sign using the approved Developer ID Application identity and the repository's hardened-runtime configuration. Preserve the signing identity and toolchain version in evidence; never record private keys or passwords.
3. Verify the code signature on the final packaged artifact and its nested code using Apple's verification tools. Require the approved Team ID and expected signing identity.
4. Submit the exact final distribution artifact to Apple notarization using the authorized credentials and record the submission ID, request time, and final notarization result.
5. Require an accepted notarization result, staple the ticket to the final artifact where supported, and validate the stapled ticket.
6. Run Gatekeeper assessment on the final distributed artifact on a supported macOS host. Record OS version, architecture, command output, operator and UTC time.
7. Independently download the distributed artifact and reconcile its bytes/digest with the signed release evidence.

A successful upload or notarization submission is not acceptance. Keep HOLD for rejected, pending, invalid, unstapled-when-required, Gatekeeper-rejected, wrong-Team-ID, or mismatched artifacts. Do not claim notarization from build configuration alone.

## 6. Linux — AppImage signature and verification

For the exact final Linux AppImage:

1. Confirm candidate source SHA, manifest digest, artifact filename, architecture, byte size and SHA-256.
2. Use the approved keyless Sigstore/Cosign workflow and its protected GitHub Environment authorization.
3. Require the workflow to sign the exact uploaded draft-release AppImage bytes, verify the resulting bundle against the expected workflow identity and OIDC issuer, and retain the bundle as a separate release asset.
4. Download the AppImage and bundle independently; run Cosign blob verification against the approved workflow identity and issuer.
5. Reconcile the downloaded AppImage digest and size with the artifact record.

The Sigstore bundle is an integrity/authenticity attestation for exact bytes and workflow identity. It is not Linux desktop code-signing trust, source/build provenance, malware review, or native acceptance. Follow `docs/LINUX-APPIMAGE-SIGNING.md` for the exact workflow and verification command.

## 7. Evidence packet and independent review

Retain one immutable evidence packet per candidate and platform artifact. It must contain:

- Candidate full source SHA, tree SHA, immutable ref, manifest path and SHA-256.
- Accepted Exact-SHA CI and Drift-26 adjudication references.
- Build workflow/run IDs, provenance, OS/architecture and toolchain versions.
- Artifact filename, format, size, pre-signing and final SHA-256 values.
- Signing identity, certificate/Team ID/thumbprint or Sigstore workflow identity as applicable.
- Signature verification command, tool version, complete output and exit code.
- Timestamp evidence where required.
- macOS notarization submission ID, final result, staple validation and Gatekeeper assessment.
- Linux Sigstore bundle filename, digest, verification identity and issuer.
- Independent downloaded-byte reconciliation results.
- Operator, UTC timestamps, independent reviewer, release-owner approval reference, exceptions and disposition.

Do not store private keys, signing certificates with private material, passwords, API keys, access tokens, or unredacted secret-bearing logs in the evidence packet. Reference protected secret identifiers only when necessary.

An independent reviewer must verify that every signature, notarization result, bundle, and downloaded artifact refers to the same approved candidate and exact artifact digest. The reviewer records identity, role, date, evidence references, exceptions and explicit acceptance or rejection.

## 8. Aggregate S3 acceptance and stop conditions

S3 is PASS only when every required platform artifact has completed its applicable signing and verification procedure, all required notarization and Gatekeeper checks have completed, downloaded bytes reconcile, evidence is complete, and an independent reviewer has accepted the packet.

Use only PASS, FAIL, BLOCKED, NOT RUN, and NOT APPLICABLE for completed dispositions. Pending submissions or missing results are PENDING/BLOCKED, never PASS. An OS/architecture may be NOT APPLICABLE only with an explicit release-policy basis and release-owner approval.

Keep the release gate HOLD if:
- Any predecessor gate is incomplete, stale, failed, or tied to another SHA.
- The immutable candidate or manifest identity is missing or ambiguous.
- Any artifact's source SHA, manifest, filename, architecture, size, or digest is mismatched.
- A signature is invalid, the signer is not independently approved, or required timestamp evidence is absent.
- macOS notarization, stapling, or Gatekeeper verification is pending or rejected.
- Linux bundle verification fails or the workflow identity/issuer is unexpected.
- Downloaded bytes do not reconcile with the approved artifact record.
- Evidence is incomplete or independent review is absent.
- A source, dependency, workflow, toolchain, packaging input, or artifact changes after approval.

A failure requires investigation and a new candidate/evidence linkage where identity changes. Never overwrite earlier failures, silently rebuild, waive a mandatory platform gate, publish a draft release, or convert a pending result into PASS.

## 9. Current disposition and handoff

**HOLD — S3 EXECUTION NOT STARTED; NO SIGNING OR NOTARIZATION IS CLAIMED.**

This contract is prepared independently of the unresolved Drift-26 binary payloads and the pending snapshot-push approval because it records only generic acceptance criteria and uses no candidate-specific SHA, artifact, secret, or signing result. It does not resolve Drift-26 and cannot be executed until all four predecessor gates in §2 are accepted.

After S3 is dynamically verified and the signing evidence is independently accepted, proceed to Native acceptance, then Operational/security sign-off, then the explicit release-owner GO/HOLD decision. A GO decision belongs only to the accountable release owner and must identify the exact candidate and evidence packet.

## 10. Authoring and verification boundary

This PR is a documentation contract and static Node regression guard only. Its author did not access the operator's local filesystem, obtain Drift-26 binary payloads, run a push, create or freeze a release candidate, dispatch CI, execute tests, build artifacts, access signing credentials, sign, notarize, staple, publish, or perform native acceptance. Static source inspection is not test execution or release acceptance. Keep this PR Open/Draft/HOLD.
