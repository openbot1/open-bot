# S11 — Release Artifact Attestation Producer Integration Specification

**Document type:** release-gate implementation specification only.  
**Status:** Draft / HOLD; no workflow or release behavior is changed by this PR.  
**Remote source baseline:** public `main` at `c4ec84843448e96ec626304d6383929a85b8a804` (2026-12-09).  
**Sequence:** Proposed S11 after S10 Installation, Upgrade and Recovery Acceptance (PR #119). This slice addresses an explicit gap in the current release-provenance policy: no native release workflow currently emits GitHub Artifact Attestations.

## 1. Purpose and exact gap

`docs/RELEASE-ATTESTATION-PROVENANCE.md` defines verification of signed SLSA provenance for each final release artifact. It also explicitly says the current `main` tree has no release-build workflow that generates GitHub Artifact Attestations.

The native draft workflow already:
- requires a manual dispatch from `main` and validates the requested immutable release tag, root version and full source SHA;
- checks out the validated tag SHA on the native platform runner;
- runs version check, build, typecheck, full suite and platform tests;
- builds/signs/notarizes (where required) and uploads artifacts to a GitHub draft Release;
- checks that the draft Release and platform assets exist.

However, it does not emit a cryptographically signed provenance attestation for the final uploaded DMG, NSIS installer or AppImage. Uploaded-asset SHA-256 metadata and native signatures are separate controls and do not replace build provenance.

S11 specifies the narrow producer integration. It does not create an attestation now, generate release artifacts, or claim that any current artifact is attested.

## 2. Existing implementation inspected

The current `main` source inspected for the specification contains:

- `.github/workflows/native-draft-release.yml` — manual-only `release-mac`, `release-win` and `release-linux` jobs that build/package and upload to a GitHub draft Release.
- `apps/desktop/electron-builder.yml` — macOS DMG with Developer ID signing/notarization, Windows NSIS with Authenticode signing, and Linux x64 AppImage (not code-signed by the current builder configuration).
- `scripts/release-preflight.mjs` — exact tag/version, clean-tree, version metadata and platform credential preconditions.
- `docs/RELEASING.md` and `docs/RELEASE-APPROVAL-RECORD.md` — native trust checks and uploaded-byte reconciliation.
- `docs/RELEASE-ATTESTATION-PROVENANCE.md` — downstream verification policy; it describes the current producer gap on main.

PR #129 proposes the attestation producer steps and #135 pins the remaining third-party actions; neither is merged or independently verified. The candidate does not make any real artifact attested merely by existing as code.

S11 must integrate with this actual flow rather than add a second release publisher, a new update server, a new signing identity, or a parallel release pipeline.

## 3. Implementation candidate and file boundary

The current implementation candidate is [PR #129](https://github.com/openbot1/open-bot/pull/129), with [PR #135](https://github.com/openbot1/open-bot/pull/135) as the follow-up that pins the remaining third-party workflow actions to full commit SHAs. Both remain Draft/HOLD and their exact-head CI has not completed. The intended implementation boundary is limited to:

1. `.github/workflows/native-draft-release.yml`
   - Add only the permissions required by the attestation action to the three native artifact jobs.
   - After `npm run release:mac`, attest the final signed/notarized DMG file(s) in `apps/desktop/release/`.
   - After `npm run release:win`, attest the final Authenticode-signed NSIS installer file(s) in `apps/desktop/release/`.
   - After `npm run release:linux`, attest the final AppImage file(s) in `apps/desktop/release/`.
   - Keep the current manual-only trigger, exact tag/source validation, native runner choice, release environment protection, concurrency, test gates and draft-only publication boundary.
2. `tests/release-artifact-attestation-workflow-v1.test.mjs`
   - Add static regression checks for the exact pinned action, required job permissions, one attestation step per platform, platform-specific subject globs, placement after the final package/sign/upload command and before final asset reconciliation, and preservation of the manual/draft-only boundary.
3. `docs/RELEASE-ATTESTATION-PROVENANCE.md`
   - Update the producer limitation only after the implementation is present.
   - Document the exact workflow identity, attestation output/evidence locations, verification command and any platform-specific limitation.
   - Do not state that production artifacts are attested until a real authorised run has produced and independently verified the exact artifact attestations.

No changes are proposed to application runtime, updater logic, app version, package manifests, lockfiles, signing credentials, release tags, release assets, `ci.yml`, or the separate Linux AppImage Sigstore-bundle workflow.

## 4. Action pin and permission contract

The reviewed upstream `actions/attest` release inspected for this spec is **v4.2.2**, immutable commit:

`1e69f48acb82d1966a394da916b4c1698aa569d6`

The implementation must pin the action to that full commit SHA, with a comment identifying v4.2.2. Do not use a floating `@v4` tag in the production workflow.

For the current binary file subjects (`*.dmg`, `*.exe`, `*.AppImage`) the action needs Sigstore OIDC signing and attestation persistence:
- `id-token: write`
- `attestations: write`

The native jobs retain `contents: write` because the existing workflow uploads installers and Sigstore bundles to a GitHub draft Release. The action's separate `artifact-metadata: write` permission is for creating an artifact storage record; it is not required for ordinary file subjects when `push-to-registry` is false and no OCI storage record is created. Do not add it to these jobs unless the workflow intentionally enables that separate storage-record path and reviews its implications. Do not grant `packages: write` for file subjects.

Do not put signing material, tokens or credentials in workflow inputs, predicates, logs or the attestation subject.

Official reference: `https://github.com/actions/attest/tree/v4.2.2` (README and action.yml at the pinned tag).

## 5. Final-byte ordering and subject identity

The attested subject must be the exact final file intended for the draft Release, not a source archive, intermediate unsigned package, pre-staple DMG, or rebuilt substitute.

The proposed subjects are:
- macOS: every final `apps/desktop/release/*.dmg` produced by the macOS job after Developer ID signing and notarization/stapling.
- Windows: every final `apps/desktop/release/*.exe` NSIS installer after Authenticode signing.
- Linux: every final `apps/desktop/release/*.AppImage` after packaging. Record that the current AppImage is not code-signed by the builder. Artifact attestation is provenance, not a replacement for a publisher signature.

Implementation requirements:

1. Keep the native build/sign/notarize commands and all post-processing before the attestation step. No byte-changing operation may occur after the attested file is selected.
2. Fail closed if the expected platform output glob matches no artifact, includes a non-installer file, or does not match the files uploaded to the exact release tag.
3. Generate a separate, inspectable attestation subject for every architecture-specific final artifact. Do not silently collapse distinct DMGs/installers or infer architecture from a version string.
4. Independently compute SHA-256 for each local final file and compare it with the matching uploaded GitHub Release asset's API digest and size. If the bytes differ, fail and keep the Release draft.
5. The action step may execute after the existing `npm run release:<target>` command because that command leaves the final files in electron-builder's configured `release/` directory; place attestation before the final asset-reconciliation step. No file may be changed between upload and attestation.
6. If a future operation changes artifact bytes after attestation (including re-signing or re-stapling), discard the old attestation as evidence for those bytes and regenerate it.

The existing `sign-linux-appimage.yml` creates a detached Sigstore bundle for an uploaded AppImage. S11 does not alter that workflow. A detached bundle does not, by itself, change the AppImage bytes; if that ever changes, the attestation must be regenerated for the new bytes.

## 6. Bind provenance to the actual release source SHA

The native workflow is dispatched from `main`, validates the requested tag, then checks out the full source SHA reported by `validate-release-ref`. The implementation must prove that the generated attestation binds the subject to the **source SHA actually built**, not merely the workflow-dispatch commit or a tag name.

Required behavior:

- Carry the exact full `source_sha` output from `validate-release-ref` into each platform job and retain it with the attestation evidence.
- Inspect the generated provenance statement from a real test run. Confirm the source repository and source digest match the tag commit checked out by that platform job.
- If the default provenance generated for a workflow dispatched from `main` binds to a different source commit, do not paper over the mismatch with a log message or an unverified predicate claim. Change the triggering/checkout/provenance design so the attestation verifiably identifies the build source, then repeat the test.
- Keep the workflow identity separately identifiable as the trusted producer. The signer workflow must be the approved `openbot1/open-bot/.github/workflows/native-draft-release.yml` at its reviewed immutable workflow revision.
- Record the exact workflow run URL, tag, source SHA, platform, architecture, subject filename, subject digest, attestation ID/URL and verification result.

A successful attestation command is not sufficient if the source digest or signer identity is wrong.

## 7. Verification contract

For every final installer, an independent verifier must:

1. Download the exact asset from the still-draft GitHub Release.
2. Recompute SHA-256 and byte size locally.
3. Compare the local final file, independently downloaded asset and GitHub Release API digest.
4. Verify the attestation against the exact file with GitHub CLI, the repository identity, the approved signer workflow and the expected full source commit SHA. Use the SLSA provenance predicate type `https://slsa.dev/provenance/v1`.
5. Preserve the complete JSON verification output and inspect the subject digest, predicate type, signer certificate/issuer, source repository/digest and verified timestamp/transparency evidence.
6. Complete native signing checks independently: macOS codesign/Gatekeeper/notary/stapler, Windows Authenticode publisher identity, and the explicit Linux unsigned boundary.
7. Confirm the Release remains a draft. The workflow and this spec do not authorize publication.

The expected verifier command shape is:

```bash
gh attestation verify "<exact-downloaded-artifact>" \
  --repo "openbot1/open-bot" \
  --signer-workflow "openbot1/open-bot/.github/workflows/native-draft-release.yml" \
  --cert-oidc-issuer "https://token.actions.githubusercontent.com" \
  --predicate-type "https://slsa.dev/provenance/v1" \
  --source-digest "<full-40-character-source-sha>" \
  --format json
```

Use the exact signer workflow syntax supported by the installed GitHub CLI version; do not weaken identity/source checks if CLI behavior differs. A checksum, API digest, successful build, signature or notarization result cannot substitute for provenance verification.

## 8. Acceptance evidence required for the implementation

The implementation PR must remain Draft/HOLD until Muse independently verifies the exact implementation head.

Required evidence:

- Focused static workflow guard: `node --test tests/release-artifact-attestation-workflow-v1.test.mjs`.
- YAML parsing and inspection of all three native jobs, action pin and permission scope.
- `npm run version:check`, build, typecheck and the required full-suite gate on the exact candidate SHA.
- A manual, release-owner-authorized validation run against a disposable draft release/tag; no publication.
- One valid attestation per final platform/architecture asset.
- A successful `gh attestation verify` for every independently downloaded final asset, with source digest matching the checked-out release tag SHA.
- Three-way byte reconciliation: local final artifact SHA-256, independently downloaded uploaded bytes SHA-256, and GitHub API asset digest.
- Exact run IDs, job IDs, job logs, workflow revision, action SHA, source SHA, asset filenames/sizes/digests, attestation URLs and verification JSON retained in the restricted release evidence record.
- Failure-injection or negative evidence showing that missing files, digest mismatch, wrong source SHA, unexpected signer workflow and non-draft release state remain fail-closed.

Static assertions and PR CI do not prove a real release artifact is signed, attested, or ready to publish.

## 9. Dependencies, limitations and HOLD boundary

- S10 (#119) defines the candidate-bound installation/upgrade/recovery evidence packet; S11 adds provenance production to the artifact trust chain.
- S7's 18-path Drift-26 original-byte evidence remains an upstream release blocker. S11 does not waive it or accept generated substitutes.
- S8 native artifact acceptance and S9 secure updater installation remain separate gates. Attestation does not replace native acceptance or implement automatic update installation.
- The existing release procedure still keeps releases in draft pending independent approval. No release exists merely because a workflow or attestation specification is present.
- Current main already includes LF checkout attributes (`.gitattributes: * text=auto eol=lf`) and CRLF normalization in `scripts/sync-version.mjs`; do not carry duplicate #79/#80 line-ending fixes into this specification.
- The implementation candidate remains blocked from a release run until an administrator configures an applicable protected-tag ruleset. The current repository readback has no rulesets and `main.protected=false`. Do not weaken #129's `GITHUB_REF_PROTECTED` preflight to bypass this missing prerequisite.

**Status: Draft / HOLD — one documentation/specification file only. No workflow change, test execution, release build, signing, attestation, download, upload, or publication was performed by this author. Not LAND-READY and not release GO.**
