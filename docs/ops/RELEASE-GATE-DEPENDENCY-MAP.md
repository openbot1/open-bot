# Release-gate dependency map

**Snapshot:** public `main` at `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` (2026-12-03).  
**Disposition:** operator index only. Every listed PR remains subject to independent review and explicit authorization. This document does not grant permission to dispatch CI, handle signing credentials, publish artifacts, merge, or release.

## Current gate state

The release gate is **HOLD**. No end-to-end release acceptance is established. Historical CI success on a different commit, a base-branch push run, a documentation contract, or a static review is not a substitute for evidence on the exact candidate SHA.

## Dependency order

The order below separates prerequisites from release slices. S7 is listed exactly once and must be resolved before snapshot reconciliation because the immutable candidate must account for the original tracked/binary paths.

| Order | Gate / slice | Existing PRs | Required exit evidence | Current state |
|---:|---|---|---|---|
| 0 | CI and Windows prerequisites | #96, #79, #80, #91, #93, #94 | #96 accepted and landed before manual dispatch; #79/#80 resolved and landed; required CI workflow can execute; platform smoke and full-suite shard outcomes are recorded on the exact candidate SHA | **HOLD** — #96, #79, #80, #91, #93, #94 are open Drafts; no exact-head green gate |
| 1 | S7 Drift-26 evidence reconciliation | #90, #95, #100 | For each of ten office fixtures, recover and compare original bytes (CI-generated substitutes do not count); for each of eight EventLog PNGs, record Huy's explicit recover-or-retire decision; record provenance, byte length, SHA-256, Git blob identity, candidate SHA, and independent review | **HOLD** — inventory and intake protocol exist as Drafts; original evidence and owner decisions remain outstanding |
| 2 | S1 snapshot reconciliation | #67 | Reconcile the immutable candidate tree, including every required tracked/binary path after S7 disposition; retain exact candidate SHA and independent evidence | **HOLD** — Draft; stacked on #79 and blocked by CI prerequisites and S7 |
| 3 | S2 immutable release-candidate freeze | #68 | Freeze the reviewed candidate identity and reject drift after the freeze | **HOLD** — Draft; stacked on the snapshot-reconciliation chain |
| 4 | S3 exact-SHA CI evidence | #69 | Complete and retain the full required CI inventory against the frozen exact SHA; no stale/base-run substitution | **HOLD** — Draft; depends on the frozen candidate and usable dispatch |
| 5 | Signing and notarization | #70, #101 | Use real authorized Apple signing/notarization credentials; validate credential paths without exposing secret contents; produce signed/notarized artifacts and retain verification/stapling evidence | **HOLD** — acceptance contract and key-file preflight are Drafts; no signing/notarization was performed |
| 6 | Updater discovery and handoff | #71 | Verify update discovery, version/channel selection, and the documented manual handoff against the approved signed release | **HOLD** — Draft contract; no live update handoff accepted |
| 7 | S4 post-artifact evidence | #72 | Capture artifact provenance, hashes, platform/build identity, signing/notarization evidence, and independent acceptance records | **HOLD** — Draft contract; requires real artifacts |
| 8 | S5 hash-only production snapshot manifest | #73 | Generate and independently verify the manifest from the exact frozen candidate/artifact set; keep secrets and credential contents out | **HOLD** — Draft contract; no accepted release manifest |
| 9 | S6 README / TESTING status reconciliation | #74, #99 | Make public documentation match the actual landed state and distinguish local operator reports, public-main state, historical tests, and exact-head evidence | **HOLD** — Draft documentation changes; do not present proposed PRs as landed policy |
| 10 | S8 native artifact acceptance | #75 | Verify real native artifacts on supported platforms, including identity, integrity, launch/install behavior, and signed/notarized provenance | **HOLD** — Draft contract; depends on S7 and real artifacts |
| 11 | S9 secure updater installation | #76 | Verify authenticated update metadata, signature/hash checks, safe installation/rollback behavior, and the accepted native artifact on supported platforms | **HOLD** — Draft contract; depends on S8 and the approved signed release |

## Operator runbooks and status surfaces

- #97 — `docs/ops/EXACT-HEAD-CI-VERIFICATION.md`: exact-head CI verification runbook.
- #98 — `docs/ops/CI-SHARDING-VERIFICATION.md`: CI sharding verification runbook.
- #99 — `README.md` and `docs/TESTING.md`: current release-evidence clarification.
- #89 — production-readiness status and cycle evidence ledger.
- #95 — `docs/ops/S7-DRIFT-26-ADJUDICATION.md`: 18-path S7 register.
- #100 — `docs/ops/S7-BINARY-EVIDENCE-INTAKE-PROTOCOL.md`: original-binary evidence intake protocol.

These are proposed changes while Draft. They must not be described as repository policy until independently reviewed and landed.

## CI evidence interpretation

At the 2026-12-03 09:08 +07 observation, runs #888, #889, and #890 were terminal failures. Each had two successful platform jobs, two Windows failures, and two full-suite cancellations at the six-hour cap. Runs #891–#894 remained in progress. Run #895 was a push run on `0dcacca195797750bf09a28506c8d44e43ac5f8b`; it was not the current PR #101 head. PR #101's live head metadata still reported `4702bafdebf02a0da4d1f912dc932b65844c7b09`, and run #899 was its `pull_request` run, still queued at the observation. No exact-head green gate was established.

For every release decision, record the workflow run ID, event, actual full `head_sha`, run conclusion, and all required job conclusions. Push events on a matching or ancestor commit are not substitutes for the `pull_request` run on the current PR head.

The historical PR #85 sharding experiment ended with failures/cancellations; PR #91 is a later Linux-only four-shard proposal with host-tool setup, and #93 adds file-level progress diagnostics on the #91 branch. Neither a historical run nor a stacked Draft PR is a current release pass.

## Non-negotiable HOLD boundaries

1. PR #49–#66 remain execution-risk locked. Do not checkout, apply, build, test, or import fetched code from those PRs without Huy's explicit written permission.
2. Do not dispatch #67 until #96 is accepted and merged by an authorized maintainer and dispatch is explicitly authorized.
3. Do not infer restoration of original binary evidence from generated substitutes.
4. Do not sign, notarize, publish, tag, or distribute artifacts as part of documentation authoring.
5. Do not merge, push to `main`, or mark any PR Ready as part of this index.
6. Any exact-head claim must use the full 40-character SHA and the run triggered for that exact head.

## Verification boundary

GitHub-only documentation authoring. No checkout, test, build, typecheck, YAML parse, workflow dispatch, signing, notarization, artifact generation, or release operation was performed for this document. Independent review is required before landing.

**Draft + HOLD — NOT LAND-READY.**
