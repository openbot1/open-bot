# S13 — Post-Release Operational Monitoring and Incident Closure Contract

**Document type:** post-release operations specification / evidence contract only.  
**Status:** Draft / HOLD. This document does not monitor users, collect telemetry, change a release, withdraw assets, or authorize a production action.  
**Source baseline:** public GitHub `main` at `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` (2026-12-06).  
**Sequence:** proposed S13 after S12 — Release Publication Authorization and Post-Publication Verification (PR #122). S13 governs the operational observation period after an explicitly approved publication. It does not imply that S1–S12 have passed or that a release is currently published.

## 1. Purpose and exact gap

S12 defines the authorization boundary for publication and the immediate checks that prove the public Release matches the approved candidate. Those checks establish a point-in-time result; they do not define who watches the release afterwards, how later signals are evaluated, how a distribution incident is contained, or what evidence is required before an incident can be closed.

S13 defines one candidate-bound operational record and a controlled monitoring/incident process that:

- continues integrity checks against the exact published Release ID, immutable tag target, full source SHA, release track and per-platform artifact inventory;
- detects later changes to public release metadata, uploaded bytes, attestation/trust evidence or release-discovery handoff;
- receives and triages actionable reports without adding product telemetry or collecting private user data;
- assigns incident authority, severity, containment, communications and remediation ownership; and
- requires independently reviewed closure evidence rather than treating a mitigation, new upload or elapsed time as proof of resolution.

S13 is an operator contract, not a service, monitoring implementation or promise of 24/7 support.

## 2. Dependencies and fail-closed sequencing

An S13 monitoring record may be prepared while upstream work remains Draft, but monitoring can be marked ACTIVE only after all applicable prerequisites below have PASS evidence for the same release candidate:

1. S1 snapshot reconciliation and S2 immutable candidate freeze are accepted for one exact source tree and commit.
2. S3 exact-SHA CI has terminal successful outcomes for every required job; queued, in-progress, cancelled, unexplained skipped, stale or different-SHA runs are not a pass.
3. S4/S5 artifact evidence and the hash-only manifest bind every required platform/architecture artifact to the candidate.
4. S6 public documentation reflects the verified, landed state.
5. S7 Drift-26 has its required 18-path original-byte evidence and owner adjudications; generated substitutes are not equivalent.
6. S8 native artifact acceptance and S9 secure-updater checks pass wherever the release claims those capabilities. A manual-download handoff must not be described as automatic installation.
7. S10 installation, upgrade and recovery acceptance has the required same-candidate platform and data-safety evidence.
8. S11 attestation production and independent verification cover every exact final artifact and the full source SHA actually built.
9. S12 records the explicit publication approval and verifies the resulting public Release, tag, uploaded assets, trust evidence and supported release-discovery handoff.

If a prerequisite is missing, stale, failed or ambiguous, the disposition is **BLOCKED / HOLD**. Do not describe an unapproved or unpublished candidate as being in post-release monitoring. A Draft specification, test pass on another SHA, checksum without byte reconciliation, or incident-free period is not a substitute for a prerequisite.

## 3. Candidate identity and monitoring record

Create one S13 record for each published release. It must be stored in the project's approved evidence location and contain at least:

| Field | Required value |
|---|---|
| Product identity | Product name and root package version |
| Source identity | Immutable tag, dereferenced full 40-character source SHA and source tree SHA |
| Release identity | Repository, GitHub Release ID, canonical URL, published timestamp, release track and publisher |
| Artifact inventory | Exact filename, OS/architecture, byte size and SHA-256 for every approved asset |
| Trust evidence | Native signature/notarization result where applicable and S11 attestation identity/verification reference |
| S12 decision | Exact approval reference, reviewer, publisher, immediate post-publication verification packet |
| Monitoring window | Start/end timestamps, timezone, scheduled checkpoints and any approved extension |
| Ownership | Operations lead, release owner, security contact and independent reviewer |
| Status | BLOCKED, ACTIVE, ALERT, INCIDENT OPEN, MITIGATED / WATCH or CLOSED |

Every observation and incident must point back to this record. Never identify a release by version string, filename, branch name or URL alone. Do not transfer a PASS from a previous release, artifact generation, platform or architecture.

## 4. Monitoring scope and allowed evidence sources

Monitoring is limited to evidence the project can lawfully and safely inspect. The operator must distinguish a directly observed fact from a user report, an inference or an unverified allegation.

### 4.1 Public release and supply-chain integrity

At each scheduled checkpoint, and immediately after a credible integrity alert, verify:

- the canonical repository and Release ID still identify the approved release;
- the immutable tag still dereferences to the approved full source SHA;
- the release track and public/prerelease state remain as approved;
- each expected asset remains present with the exact approved filename, platform/architecture mapping, positive size and SHA-256 digest;
- independently downloaded public asset bytes still reconcile with the approved digest;
- S11 attestations remain verifiable for each exact asset, signer workflow identity and source digest; and
- native signing/notarization claims still correspond to the same final bytes and approved platform scope.

A mismatch, missing asset, changed digest, wrong tag target, unexpected signer or invalid attestation is an integrity incident, not a documentation-only discrepancy. Preserve evidence before any authorized corrective action.

### 4.2 Release availability and user handoff

At each checkpoint, verify the official release page/API remains reachable and presents the intended version, track, platform inventory and manual-download guidance. Where a supported product-facing release-discovery check exists, record the OS, architecture, application build, profile type, observed version and destination. A check on one platform does not certify another.

Do not claim the application automatically installs updates unless that behavior has separately been implemented and accepted under S9. A visible notification or working release link proves neither authenticated installation nor successful upgrade/recovery.

### 4.3 Operational and security reports

Accept actionable reports through the project's explicitly published support/security channels and existing public issue process. Classify each item as a confirmed observation, reproducible report, unverified report or duplicate. Seek only the minimum sanitized material needed to reproduce and assess the issue.

Examples include reproducible startup/installation failures, platform-specific regressions, data-preservation or recovery failures, unexpected release discovery, security vulnerability reports, artifact-integrity warnings and documented support escalations.

Do not treat public issue volume, reaction counts, download counts or anecdotal comments as a reliable failure rate without a known denominator, time window and sampling method. Where a metric cannot be measured reliably, record **UNKNOWN** rather than estimating it.

### 4.4 Explicit privacy and product boundary

This contract does not authorize adding analytics, crash reporting, remote diagnostics, background network callbacks, account requirements, telemetry, automatic uploads or new product permissions. Do not instrument the desktop app as part of S13.

The existing local-first / no-telemetry product boundary remains unchanged. Use public repository/release evidence and reports that a user deliberately submits. Never request or retain passwords, tokens, private keys, Vault contents, raw conversations, prompts, workspace files, personal databases or unrestricted diagnostic bundles. Any voluntary diagnostic attachment must be scoped, sanitized by its owner and handled under the project's existing access/retention rules.

## 5. Monitoring cadence and checkpoints

Before publication, the release operator must assign named coverage, time zone, checkpoint timestamps, escalation contacts and the approved monitoring window. The following is the minimum planning cadence; it is not a claim that staffed 24/7 coverage exists:

| Checkpoint | Minimum activity |
|---|---|
| T+0 to 1 hour | Reconfirm public Release/tag/assets/trust state after S12; verify the release page and supported discovery/manual handoff; open the monitoring record |
| Within 24 hours | Recheck integrity and availability; triage every known actionable report; record platform-specific reports and unresolved unknowns |
| Daily through 72 hours | Repeat integrity and handoff checks; review new issues/security advisories; update incident ownership and user communications |
| Day 7 | Conduct an independent operational review of trend evidence, platform coverage, open incidents, mitigations and follow-up work |
| Day 30 | Close the initial observation window only if closure criteria are met; otherwise record the approved extension, owner and next review date |

The release owner may require more frequent checks or a longer observation window based on risk. Any shortened window or reduced platform scope requires a written, candidate-bound rationale and independent review before publication. An unattended interval must be recorded as **NOT OBSERVED**, not silently counted as healthy.

## 6. Alert classification and incident severity

Use one incident identifier per independently tracked event. Link related reports without collapsing distinct affected versions or artifacts. Assign the highest applicable severity and revise it when evidence changes.

| Severity | Trigger examples | Required disposition |
|---|---|---|
| SEV-0 — Critical integrity/security | Confirmed artifact tampering, tag/source substitution, compromised signing/attestation identity, malicious distribution, or credible severe vulnerability affecting users | Immediate distribution HOLD; page/notify the authorized release and security owners through the approved escalation route |
| SEV-1 — Critical user impact | Confirmed widespread startup/install failure, material data loss/corruption, broken recovery, or a severe platform-wide regression | Distribution HOLD for the affected scope; incident lead and release owner assigned immediately |
| SEV-2 — Major scoped impact | Reproducible high-impact failure limited to a platform, architecture, release track or installation path, with no evidence of broader compromise | Restrict promotion/affected scope as authorized; assign an owner and documented mitigation plan |
| SEV-3 — Minor | Low-impact defect, documentation mismatch or support issue with a safe workaround and no integrity/data-safety concern | Track and prioritize; do not conceal it or misclassify a security/integrity signal as minor |

The severity label alone does not authorize a withdrawal, replacement, tag move, asset deletion, user notification or emergency publication. Those actions remain subject to the project's established maintainer/security authority.

## 7. Detection, escalation and containment

For every actionable alert:

1. Record the detection time (UTC and project-local time), reporter/source, exact release identity, affected platforms/artifacts, observed facts and evidence references.
2. Acknowledge receipt through the approved channel and classify confidence: confirmed, reproducible, credible but unverified, or unsubstantiated. Do not delay a protective HOLD while waiting for complete root-cause certainty when an integrity or severe safety risk is credible.
3. Assign an incident lead, release owner, technical action owner and security/data-safety contact as applicable. Record who has decision authority; do not infer it from repository permissions.
4. Preserve relevant Release/API snapshots, tag resolution, asset hashes, attestations, workflow run/job references, sanitized logs, timestamps and report provenance. Keep original evidence immutable and access-controlled.
5. Decide and record the affected scope: release ID, tag, source SHA, artifact filename/digest, OS/architecture, track, version range and known/unknown exposure.
6. Apply the authorized containment decision. Options may include pausing promotion, stopping further distribution/announcements, marking an affected release unavailable through the approved channel, or preparing a separately reviewed forward-fix. Do not modify evidence or silently replace a public artifact.
7. Communicate confirmed impact and safe user guidance through approved channels. Separate confirmed facts from investigation hypotheses; avoid exposing reporter identities or exploit details.
8. Set the next update time, even when the root cause is unknown. Escalate missed ownership/response commitments to the named release authority and record the gap.

For a credible SEV-0/SEV-1 event, start the escalation immediately using the published on-call/maintainer/security contacts. If no staffed contact is available, record the coverage gap and keep the affected distribution status at HOLD; do not invent a response-time guarantee.

## 8. Remediation and re-release boundary

Every proposed mitigation must identify the exact affected and target versions, source SHAs, assets, supported platforms and user impact. Distinguish:

- **Containment:** reduces immediate exposure but does not prove the defect is fixed.
- **Mitigation:** a documented safe workaround or distribution restriction.
- **Forward-fix:** a new, separately reviewed candidate with its own CI, artifacts, native trust, S7–S11 evidence as applicable, and S12 publication authorization.
- **Withdrawal/replacement:** an explicit maintainer action under established authority; preserve the original incident and artifact evidence.

Never overwrite or move an immutable tag to repair an incident. Never substitute a rebuilt file under an already approved filename without a new digest, full evidence reconciliation and a new explicit approval. Do not describe a rollback as safe until S10's applicable restore and compatibility evidence supports it. A patched source tree or green CI alone is not proof that replacement artifacts are trusted or users are recovered.

S13 does not authorize a release, hotfix, tag, publication, withdrawal, forced update, automatic installer action or user-data operation.

## 9. Incident evidence and closure criteria

An incident may move to MITIGATED / WATCH when an authorized containment or workaround is active and residual risk, owner and review date are explicit. It may move to CLOSED only when the record contains all applicable items below:

- unique incident ID, severity history, detection/acknowledgement/escalation timestamps and a factual impact statement;
- exact affected release, tag, source SHA, artifact names/digests, platform/architecture and known exposure window;
- preserved evidence references and a timeline of decisions/actions, including any period not observed;
- root-cause analysis with confidence level, or an explicit unresolved-cause statement and rationale;
- mitigation/remediation outcome and independent verification against the exact target build/artifact/platform scope;
- proof that any replacement release followed the full required gate sequence, including its own S12 approval and post-publication checks;
- user/security communication record, or an explicit decision that communication was not required with rationale;
- residual risks accepted by the authorized release owner, linked follow-up issues, named owners and due dates;
- confirmation that sensitive evidence was minimized, access-controlled and retained/deleted under the applicable project policy; and
- independent reviewer disposition and explicit release-owner closure approval.

An incident with unresolved severe impact, unverified artifact integrity, an unowned follow-up, missing evidence or an unreviewed risk remains OPEN / HOLD. Elapsed time, a closed GitHub issue, a merged fix, a green workflow or a published replacement does not automatically close an incident.

Incident closure is not release acceptance. A new or replacement candidate must independently satisfy its applicable release gates; closure of one incident cannot waive S1–S12 for another candidate.

## 10. Roles and decision rights

| Role | Accountability |
|---|---|
| Operations lead | Maintains the checkpoint schedule, evidence record, issue triage, ownership and next-update commitments |
| Incident lead | Coordinates investigation, severity, impact scope, containment and timeline; may recommend but cannot self-authorize publication |
| Technical action owner | Produces reproducible diagnosis, remediation and exact-build verification evidence |
| Security contact | Handles vulnerability/supply-chain reports and restricted disclosure under established project policy |
| Independent reviewer | Challenges the evidence, verifies the target artifact/build and reviews the proposed closure |
| Release owner / authorized maintainer | Makes explicit distribution, withdrawal, replacement and closure decisions within existing project authority |

One person may hold multiple roles only where project policy permits, but the independent-review requirement must remain genuinely separate from the work being reviewed. Do not invent an emergency approver or broaden authority through this document.

## 11. S13 acceptance record and status semantics

For each release, keep a checkpoint ledger with: scheduled and actual timestamp, operator, exact release identity, checks performed, result, evidence URI/hash, detected changes, reports reviewed, open incident IDs, next checkpoint and reviewer. Use these statuses:

- **BLOCKED** — one or more S1–S12 prerequisites or required authority is absent.
- **ACTIVE** — publication is approved and monitoring coverage/checkpoints are assigned.
- **ALERT** — a signal needs triage but an incident has not yet been confirmed.
- **INCIDENT OPEN / HOLD** — an incident is being investigated or requires containment.
- **MITIGATED / WATCH** — containment is active; residual risk and a further observation date remain.
- **CLOSED** — the monitoring window and required reviews are complete, every incident is closed or explicitly transferred with accepted ownership, and the release owner has approved closure.

Record PASS, FAIL, NOT RUN, BLOCKED, NOT OBSERVED and NOT APPLICABLE at the individual check level. A checkpoint with missing evidence is not a PASS. Do not aggregate independent platform checks into one green result.

## 12. Scope, non-goals and provenance

This S13 slice changes only this specification document. It does not add workflows, dashboards, telemetry, support infrastructure, application code, UI, tests, network calls, updater behavior, permissions, credentials, release assets or user-data handling. No monitoring is started and no incident is declared or closed by authoring this contract.

GitHub-only authoring. No local checkout, build, typecheck, test execution, monitoring run, artifact download, signing/notarization, publication, withdrawal or incident-response action was performed by this author. Independent review must inspect the exact full head and the project must separately assign real operational coverage before S13 is used.

**Status: Draft / HOLD — one documentation/specification file only; NOT LAND-READY and not release GO.**
