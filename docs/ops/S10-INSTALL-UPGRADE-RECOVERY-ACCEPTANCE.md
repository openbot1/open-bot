# S10 — Installation, Upgrade and Recovery Acceptance Contract

**Document type:** release-gate specification / evidence contract only.  
**Status:** Draft / HOLD. This document does not install, update, sign, notarize, publish, withdraw or modify any application artifact.  
**Source baseline:** public GitHub `main` snapshot `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`.  
**Gate sequencing:** proposed S10 follow-up after S9 Secure Updater Installation Contract (PR #76). This specification organizes operational evidence already described in the install, upgrade-preservation and rollback runbooks; it does not replace them.

## 1. Purpose and gap addressed

The release-gate chain already contains contracts for immutable candidate identity, exact-SHA CI, signing/notarization, update discovery/manual handoff, post-artifact intake, snapshot reconciliation, native artifact acceptance and secure updater installation. The repository also contains operator runbooks for clean install/first run, upgrade/data preservation, and rollback/forward-fix rehearsal.

What is still missing is one **candidate-bound operational acceptance record** that brings those procedures together and prevents a release decision from relying on disconnected PASS claims, mixed artifact generations, an unverified backup, or a successful first launch that says nothing about upgrade recovery.

S10 defines that record and its stop/go criteria. It is an evidence gate, not an implementation project.

## 2. Dependencies and fail-closed sequencing

S10 may be authored as documentation while upstream work remains open, but an actual S10 acceptance decision is blocked until every applicable prerequisite is satisfied:

1. The release candidate is frozen and bound to one immutable source commit SHA, tree, root product version and release tag.
2. The exact candidate has passed the mandatory version check, build, typecheck, focused regression tests and full-suite gate. Evidence must be for the exact candidate SHA.
3. S7 Drift-26 reconciliation is complete with the required original-byte evidence for all 18 paths. Generated substitutes or missing images are not equivalent evidence.
4. S8 Native Artifact Acceptance has exact platform artifacts and native test evidence for every advertised platform.
5. S9 Secure Updater Installation controls are implemented and verified on applicable platforms before any automatic/self-install behavior is treated as supported. A written contract alone is not implementation evidence.
6. Signing, notarization and publisher identity are verified for each platform where required. The existing unsigned Linux AppImage boundary must remain explicit.
7. The release owner and independent data-safety reviewer are assigned and available.

If any prerequisite is missing, mark S10 **BLOCKED** or **NOT RUN**, identify the missing evidence and do not infer acceptance from a previous candidate, a different platform, a source build, or an older run.

## 3. Existing procedures reused (not duplicated)

S10 composes these existing operator procedures:

- `docs/ops/CLEAN-INSTALL-FIRST-RUN-VERIFICATION.md` — clean profile, platform installation, first launch, Vault and first-run checks.
- `docs/ops/UPGRADE-DATA-PRESERVATION-VERIFICATION.md` — migration classification, cold backup generation, userData/workspace preservation and restore verification.
- `docs/ops/RELEASE-ROLLBACK-FORWARD-FIX-REHEARSAL.md` — rollback-versus-forward-fix decision, authority, recovery and communication rehearsal.
- PR #75 / S8 — native artifact acceptance contract.
- PR #76 / S9 — secure updater installation contract.

The S10 record must reference the exact version/revision of each procedure used. If a procedure is changed, record the revision used for the candidate and assess whether previously collected evidence remains applicable.

## 4. Candidate and artifact identity record

Create one S10 evidence record per release candidate. It must contain:

| Field | Required value |
|---|---|
| Candidate source | Full source commit SHA and Git tree SHA |
| Product identity | Root `package.json` version and intended immutable release tag |
| Release state | Draft/pre-release/release status and release owner |
| Platform tuple | OS family/version, architecture and installer/package type |
| Artifact identity | Exact filename, byte size, SHA-256 and official source URL/location |
| Trust evidence | Signature/publisher/notarization result where applicable; explicit unsigned status where not |
| Installation path | Clean install, manual upgrade or verified updater path; never infer one from another |
| Prior state | Previous approved app version, source/tag/artifact identity and backup generation |
| Evidence pointers | Restricted record locations, timestamps and reviewer identity |

Never use a filename, version string, workflow run number or download URL alone as artifact identity. Compute/verify the digest from the exact downloaded bytes. Keep source identity, artifact identity and installed-app observations as distinct evidence fields.

## 5. Operational acceptance matrix

Record a separate result for every applicable OS/architecture and installation path. Do not aggregate one platform's success into another.

| Acceptance lane | Minimum evidence |
|---|---|
| Clean install / first run | Exact artifact identity; platform installer trust; fresh disposable profile; startup, Settings, Vault status and clean close/relaunch |
| Manual upgrade | Exact prior and candidate artifacts; complete cold backup; upgrade procedure; post-upgrade userData/workspace/Vault checks |
| Secure updater installation | S9 implementation verified on the exact candidate; downloaded byte identity; staging/hash/trust/path checks; least-privilege install; truthful lifecycle and restart/recovery behavior |
| Data preservation | Backup manifest for the full userData directory and every active workspace; matching attachment/database/Vault/key generations; post-upgrade representative data checks |
| Recovery / rollback | Exact safe prior artifact; complete matching pre-upgrade restore generation; restore manifest reconciliation; restored settings, SQLite, attachments, workspaces and Vault checks |
| User handoff | Verified official download route, accurate manual/automatic installation instructions, version/platform scope and support/escalation owner |

Use only these result values:

- **PASS** — the specified operation was performed against the exact candidate/artifact and its evidence meets the criterion.
- **FAIL** — the operation was performed and a criterion failed.
- **NOT RUN** — no execution/evidence exists; include why.
- **BLOCKED** — a named prerequisite, authority, artifact, platform host or required evidence is unavailable.
- **NOT APPLICABLE** — the lane is genuinely unsupported/not advertised for this release, with release-owner rationale. Do not use this to hide an unavailable required test.

A documentation review, source inspection, CI build, mocked installer, or manually composed screenshot cannot be reported as native installation, updater, migration or recovery PASS.

## 6. Backup and data-safety gate

Before an upgrade test or recovery rehearsal:

1. Use a disposable, non-production OS account/profile and synthetic data. Never use production credentials or user workspaces.
2. Exit the application and all app-owned writers before producing the cold backup.
3. Capture the complete active Electron `userData` directory and every active workspace root, including hidden `.open-bot` data, databases, attachments, Vault stores and paired key material.
4. Preserve the OS account/profile context needed by DPAPI, Keychain or libsecret when OS-backed encryption protects stored values.
5. Create one generation manifest with relative path, file type/mode where relevant, byte size and SHA-256. Do not include secret values, conversation contents or raw Vault material.
6. Store the backup outside live profile/workspace paths on an access-controlled encrypted destination.
7. Distinguish **copy-verified** (inventory, sizes and hashes reconcile) from **restore-verified** (a rehearsal restored the complete matching generation and checked required data classes). A copy-only result is not restore proof.
8. Keep the prior approved installer and the pre-upgrade backup untouched until the candidate is accepted and the observation/retention period is approved.

If any component is missing, a digest differs, a database/attachment pair is from different generations, or the OS key context is unavailable, mark the lane HOLD. Do not attempt partial restore, reverse SQL migration, Vault recreation or in-place downgrade to force PASS.

## 7. Post-install and post-upgrade verification

Apply the detailed checks in the referenced runbooks and bind each result to the candidate record.

At minimum, verify:

- Installed product version and artifact identity match the candidate record.
- The application starts and exits normally on the target platform.
- A clean install uses a fresh userData profile and does not import pre-existing secrets or user state.
- An upgrade opens the intended prior profile and every active workspace without SQLite/schema, missing-file, attachment or permission errors.
- Representative historical records remain usable: bots/configuration, conversations/threads, tasks/projects, memory entries, attachments and workspace files as applicable.
- Vault status/backend and disposable test credential availability are verified without exposing secrets; OS-backed encryption and fallback consent are not conflated.
- A harmless local workflow persists across normal close/relaunch.
- Sanitized logs contain no unresolved migration, decryption, data-loss or permission errors.
- The pre-upgrade backup remains intact and its manifest still reconciles after the test.

Do not treat a successful window launch as proof that data preservation or Vault recovery succeeded.

## 8. Recovery and rollback acceptance

Recovery must be demonstrated using the complete matching backup generation, not a hand-selected subset.

- Preserve a quarantined copy of the failed post-upgrade state for diagnosis.
- Verify the pre-upgrade manifest before restore.
- Reinstall the exact prior approved version only after confirming it is safe and compatible with the restored data generation.
- Restore the complete matching userData and all active workspace roots from one generation under the supported original OS account/profile.
- Verify databases, attachments, workspace files, settings, bot state and Vault availability.
- Close and relaunch normally; record the restored version and backup generation.
- If the prior release is unsafe, incompatible, vulnerable or untrusted, do not recommend it as a rollback. Prefer a verified forward-fix or distribution pause according to the incident runbook.

A rollback drill is **SIMULATED** unless an actual restore was performed on disposable data. A tabletop discussion does not prove restore success. A real release rollback, artifact withdrawal, publication or user notification requires separate explicit release-owner approval and is outside this contract's authority.

## 9. Stop conditions and escalation

Immediate STOP / release HOLD applies to:

- Source/tag/artifact identity mismatch or untrusted download origin.
- Required signature, publisher or notarization check failure.
- Startup crash, installer executing unexpected code, or updater installing an unverified/mismatched byte stream.
- Plaintext secret exposure, Vault loss/decryption failure or cross-profile data exposure.
- Missing userData/workspace data, SQLite integrity failure, missing referenced attachment or mixed backup generation.
- No complete copy-verified backup before upgrade, or no restore-verified evidence where recovery is required.
- An unsafe downgrade, unresolved data compatibility, or no authorised approver.

Assign severity, incident owner, release owner, data-safety reviewer, action owner and due date. Keep the release paused until a verified mitigation/candidate and independent review close the blocker. Do not weaken security controls, suppress warnings or discard failed evidence.

## 10. Final S10 decision packet

The final packet must include:

- Candidate identity and per-platform artifact inventory.
- Exact build/full-suite and S8/S9 evidence references, with exact SHAs.
- Completed platform/install-path acceptance matrix.
- Backup generation manifest and copy/restore verification outcomes.
- Per-data-class first-run, upgrade and recovery outcomes.
- Sanitized logs, screenshots or retained CI artifacts with capture metadata and hashes.
- All FAIL, NOT RUN, BLOCKED and NOT APPLICABLE items with rationale, owner and due date.
- Independent reviewer disposition and explicit release-owner decision.
- Remaining risks and the next review/retention checkpoint.

S10 is complete only when every required advertised platform/path has PASS evidence, all required data-safety and restore gates pass, S7/S8/S9 dependencies are satisfied, and independent review plus release-owner approval are recorded. Otherwise the disposition remains HOLD.

## 11. Scope, non-goals and provenance

This PR changes only this specification document. It does not change application code, updater behavior, workflows, packaging, signing, notarization, binaries, release metadata, credentials or user data. It does not run CI, create artifacts, access signing identities or authorize production operations.

The three operational runbooks describe procedures; this S10 contract defines the candidate-bound acceptance/evidence aggregation and final gate. It does not claim that any install, upgrade, backup, restore, updater or rollback has been executed or passed.

**Status: Draft / HOLD — documentation specification only; not LAND-READY and not production GO.**
