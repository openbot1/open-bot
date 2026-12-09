# S12 — Release Publication Authorization and Post-Publication Verification Contract

**Document type:** release-gate specification / evidence contract only.  
**Status:** Draft / HOLD. This document does not publish, withdraw, replace, or modify a release.  
**Source baseline:** public GitHub `main` at `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` (2026-12-06).  
**Sequence:** proposed S12 after S11 Artifact Attestation Producer Integration (PR #121). S12 defines the controlled transition from a fully verified draft Release to a published Release, followed by verification of the public state. It does not imply that S1–S11 have passed or that an S11 producer is already deployed.

## 1. Purpose and exact gap

The existing release process already builds native platform artifacts into a GitHub **draft** Release, requires native signing/notarization checks where configured, reconciles local and uploaded bytes, and leaves the final publication action to a maintainer. It then expects the published release to appear through the GitHub Releases API and the desktop application's release-discovery UI.

The missing piece is one candidate-bound gate that proves:
- the exact draft Release reviewed by the release operator is the same Release explicitly approved for publication;
- all mandatory release-gate evidence refers to one immutable source commit, tag, version, platform/architecture set and exact artifact bytes;
- the publication action was taken by an authorized publisher after independent review;
- the resulting public Release still has the approved tag, track and exact uploaded artifacts; and
- the shipped application discovers the intended official release and presents the correct manual-download handoff.

S12 is an authorization and verification contract, not a publication mechanism. The existing manual publication boundary remains in force.

## 2. Dependencies and fail-closed sequencing

S12 cannot pass until every applicable prerequisite below has PASS evidence for the **same release candidate**:

1. **S1 snapshot reconciliation and S2 candidate freeze:** one immutable candidate tree, with no unreviewed drift after freeze.
2. **S3 exact-SHA CI:** required version check, build, typecheck, focused regressions, full suite and platform smoke checks completed against the frozen full source SHA. Required jobs must be terminal and successful; queued, in-progress, cancelled, skipped-without-approved-disposition or a run for another SHA is not a pass.
3. **Signing and notarization:** macOS Developer ID / notarization / stapling and Windows Authenticode publisher identity verified on the exact final artifacts. Record Linux AppImage as unsigned under the current configuration; do not imply a publisher signature.
4. **Updater discovery and handoff:** the supported release-discovery path selects the correct release track and opens the official release page. This is a manual-download handoff, not automatic installation.
5. **S4/S5 artifact evidence and manifest:** exact per-platform files, sizes, SHA-256, build/source identity and independently checked hash-only manifest.
6. **S6 public-documentation reconciliation:** public documentation accurately reflects the landed and verified state, not proposed Draft work.
7. **S7 Drift-26:** all 18 original-byte paths have the required original-byte evidence and independent adjudication. The ten office fixtures must not be replaced by CI-generated substitutes; each of the eight EventLog PNG paths must have Huy's explicit recover-or-retire decision and the required provenance record.
8. **S8 native artifact acceptance and S9 secure-updater gate:** the applicable native artifact and update trust checks have passed. A written contract or a manual release link is not evidence of automatic secure installation; do not claim self-install behavior that is not implemented and verified.
9. **S10 installation, upgrade and recovery acceptance:** the candidate-bound operational record, backup/restore evidence and required data-preservation checks are complete for the release scope.
10. **S11 artifact attestation production and verification:** an implemented, trusted producer has emitted a valid attestation for every exact final artifact; independent verification binds each subject digest and signer identity to the approved workflow and the full source SHA actually built.

A Draft specification, a successful static document check, historical CI on another SHA, a checksum without independent byte comparison, or an attestation specification without real generated attestations is not evidence that a prerequisite passed. If any dependency is missing, stale, ambiguous or failed, S12 is **BLOCKED / HOLD** and the GitHub Release must remain draft.

## 3. Candidate and draft Release identity

Before requesting publication approval, freeze one record containing:

- product version from the root `package.json`;
- exact release tag and the tag object's dereferenced full 40-character commit SHA;
- approved source commit SHA and source tree identity;
- release track (`stable`, `dogfood`, `nightly` or `lab`);
- candidate branch and exact-head CI workflow/run/job references;
- GitHub Release ID, canonical URL, tag name, draft/prerelease flags and target platform set; and
- the complete expected artifact inventory, including separate architecture-specific files.

The tag must resolve to the approved source commit. Do not rely on the tag name, a branch name, `target_commitish`, a workflow dispatch SHA, or a version string as a substitute for resolving the actual tag target. Never move or overwrite an existing release tag to repair a mismatch.

The reviewed GitHub Release must still have `draft: true` immediately before publication approval. Its `prerelease` value must match the approved track. The Release must belong to `openbot1/open-bot` and use its canonical release URL.

## 4. Final draft artifact and trust reconciliation

For each required platform and architecture, record one row for the exact final installer:

| Evidence | Required result |
|---|---|
| Local final artifact | Exact filename, architecture, positive byte size and independently computed SHA-256 |
| Draft Release asset | Same filename, uploaded state, positive API size and SHA-256 digest |
| Independent download | Downloaded from the exact draft Release URL; independently computed size and SHA-256 |
| Byte reconciliation | Local final bytes = independently downloaded bytes = GitHub API digest |
| Native trust | Required native signature, publisher identity, Gatekeeper/notarization/stapling result; Linux unsigned status explicit |
| S11 provenance | Successful attestation verification for this exact downloaded file, approved signer workflow/OIDC identity, SLSA predicate and source digest equal to the approved full source SHA |

No asset may be rebuilt, re-signed, re-stapled, renamed, replaced or modified after its verification evidence is collected. If any operation changes bytes, repeat the artifact hash, native verification as applicable, attestation generation and verification, and uploaded-byte reconciliation for the new final file.

The expected platform inventory must match the release's approved distribution scope. A missing platform or architecture is HOLD unless the release owner records an explicit, independently reviewed scope exception before publication and the public release notes clearly disclose the reduced availability. Do not silently publish a partial set.

## 5. Publication authority and decision record

The release approval record must be complete before the publication decision. At minimum, identify:

- **Release operator:** assembled the candidate and evidence; cannot silently waive missing checks.
- **Independent reviewer:** checked the exact source SHA, CI results, artifact inventory, signatures, hashes, attestations and draft Release state.
- **Final publisher / authorized maintainer:** owns the explicit decision to publish and performs the publication action.
- Any delegated authority, if used, must already be recognized by project policy; do not invent emergency authority in this gate.

The independent reviewer must record PASS/FAIL/NOT RUN for each required criterion and link the evidence. A PASS must point to the exact candidate and artifact. NOT RUN, an unresolved failure, a result from another SHA or an unexplained skip keeps the decision at HOLD.

The final publisher records an explicit **APPROVED TO PUBLISH** decision against the exact Release ID, tag, source SHA, track and artifact inventory. Approval of a different draft, a prior candidate or a new artifact set does not transfer.

## 6. Controlled publication action

The current repository procedure publishes the draft manually after review. S12 preserves that boundary:

1. Re-read the exact Release object immediately before publication and confirm its ID, tag, source target, track, draft state, assets, sizes and digests still match the approved record.
2. Confirm that no required workflow or evidence item became stale while approval was being collected.
3. Have only the named final publisher perform the GitHub Release publication action for that exact Release.
4. Record the actor, approval reference, action timestamp (UTC and project-local time), Release ID and URL, and the pre-publication draft snapshot.
5. Do not publish through a pull-request workflow, a push-triggered workflow, an unreviewed script, or a token exposed in logs. Do not add an automatic publication step as part of S12.

This contract does not authorize publication of the current repository state or any particular version. Publication remains a separate, explicit maintainer action after all dependencies pass.

## 7. Post-publication verification

Immediately after publication, independently query the GitHub Releases API and verify the public result against the frozen approval record:

- the same Release ID and tag are present at the canonical repository URL;
- `draft: false` and `prerelease` matches the approved release track;
- the tag still dereferences to the approved full source SHA;
- every expected asset remains present with the same filename, architecture mapping, uploaded state, positive size and SHA-256 digest;
- independently downloaded public asset bytes still match the approved local final artifact SHA-256 and size; and
- every published artifact still passes S11 attestation verification for the exact downloaded bytes, signer workflow and approved source SHA.

Then perform the supported product-facing discovery check for each applicable release track/platform:

1. Use a clean or designated test profile and the exact application build under test.
2. Confirm the release checker selects the intended stable/prerelease track and does not offer a different or older candidate as the current release.
3. Confirm the displayed version and official release-page destination match the published Release.
4. Confirm the manual download/install handoff is accurate. The current application does not self-install an update; do not treat a visible update notice as evidence of authenticated automatic installation.
5. Record PASS, FAIL or NOT RUN separately for each tested OS, architecture and track. A check on one platform does not certify another.

A published Release API entry is not, by itself, proof that the desktop app discovers the correct release. Conversely, a UI link is not proof that public asset bytes, provenance or signatures remain correct.

## 8. Failure, pause and incident handling

Do not publish when a pre-publication check fails or is incomplete.

If a post-publication check finds a tag/source mismatch, missing or changed asset, digest mismatch, invalid/missing attestation, unexpected signer, wrong track, or incorrect release-discovery target:

- mark the S12 result **FAIL / DISTRIBUTION HOLD** and record the first detection time;
- stop further promotion or distribution of the affected Release using the authorized project process;
- preserve the published Release metadata, assets and evidence for investigation; do not overwrite or move the immutable tag and do not delete evidence to make the record appear clean;
- use the existing rollback / forward-fix rehearsal and incident authority process to decide whether to pause, withdraw, mitigate or prepare a new version; and
- require a new candidate, full evidence review and explicit publication approval for any replacement.

Do not recommend a downgrade that can reintroduce a vulnerability or make migrated user data unreadable. If the safe response is uncertain, keep distribution paused and escalate to the authorized release approver.

## 9. S12 evidence packet and acceptance

Retain one restricted, candidate-bound evidence packet containing:

- exact version, tag object and dereferenced commit SHA, source tree and release track;
- exact-head workflow run IDs, job IDs, conclusions, timestamps and full source SHA;
- completed S1–S11 gate records and explicit disposition of every exception;
- draft and post-publication Release API snapshots, Release ID, canonical URL, flags and asset inventory;
- local, downloaded and API digest/size reconciliation for every asset;
- native signing/notarization records and the exact S11 attestation verification JSON for every artifact;
- publication approver, operator, independent reviewer, actor and action timestamps;
- post-publication asset re-download results and per-platform/track release-discovery observations; and
- any failure, pause, user notice, mitigation or follow-up record.

Do not store signing credentials, private keys, passwords, access tokens, raw user profiles, Vault contents or other secrets in this evidence packet.

**S12 PASS** only when all mandatory S1–S11 dependencies pass for the same candidate, publication was explicitly authorized and executed by the named publisher, the public Release matches the approved draft and immutable source, every public artifact's bytes and attestation verify, and required release-discovery checks pass with documented platform coverage.

Otherwise the result is **HOLD** (before publication) or **FAIL / DISTRIBUTION HOLD** (after publication). Do not infer GO from partial platform evidence, a successful upload, a green UI badge, or a documentation-only PR.

## 10. Non-goals and verification boundary

- No change to `.github/workflows/native-draft-release.yml`, CI workflows, signing permissions, credentials, tags, release assets or GitHub environments.
- No automated release publication, update server, update self-install, rollback service or new application behavior.
- No waiver of S7 original-byte evidence, native artifact acceptance, signing, S11 provenance, data-safety review or maintainer approval.
- No actual release build, signing, notarization, attestation generation, upload, publication, withdrawal or distribution is performed by this specification.

**Status: Draft / HOLD — one documentation specification only. GitHub-only authoring; no test, build, typecheck, YAML validation or release operation was run by this author. Not LAND-READY and not release GO.**
