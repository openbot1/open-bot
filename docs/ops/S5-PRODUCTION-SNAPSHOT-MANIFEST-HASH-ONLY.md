# S5 Production Snapshot Manifest — Hash-Only Contract

Snapshot context: 2026-11-29
Repository: openbot1/open-bot
Target base: GitHub main 05f38baeab3af91d6db30f14f2026d93dfa6e9ab
Decision: **HOLD — contract only; no snapshot manifest has been generated or reconciled**

## 1. Purpose and non-goals

This contract defines a minimal, hash-only inventory for a proposed production snapshot. It records the identity and integrity metadata needed to compare a reviewed source snapshot with a later GitHub read-back. It is not a transport archive, backup, release candidate, or authorization to push.

"Hash-only" means the manifest stores path-level metadata and cryptographic digests, not file contents or binary payloads. A digest does not prove provenance, authenticity, completeness, or successful synchronization.

This PR adds documentation and a static documentation guard only. It does not contain a populated production manifest, local NUL-delimited path list, binary bytes, or verified digest values. It does not modify docs/release-gate.md, workflow files, application code, or release assets.

## 2. Manifest identity

A generated manifest must bind to exactly one source snapshot and one comparison target. Required top-level fields:

| Field | Meaning |
|---|---|
| schema_version | Explicit manifest schema version |
| repository | Canonical repository identity |
| source_commit | Full 40-character source commit SHA |
| source_tree | Full Git tree SHA for that commit |
| target_ref | Intended destination ref, normally refs/heads/main |
| target_base_commit | Full SHA observed before an authorized update |
| created_at_utc | UTC timestamp of manifest generation |
| entries | Complete, deterministically ordered path inventory |
| manifest_sha256 | SHA-256 of canonical serialized manifest, excluding this self-field |

Never identify a source using only an abbreviated SHA, branch name, mutable tag, commit message, or PR number.

## 3. Path entry schema

Each entry describes one repository-relative path and contains only:

- path: normalized repository-relative path using forward slashes.
- change: one of added, modified, deleted, or unchanged.
- mode: exact Git file mode, such as 100644, 100755, or 120000; do not normalize away executable or symlink mode.
- size_bytes: byte length of exact file content when bytes are available.
- sha256: SHA-256 of exact raw file bytes for added, modified, or unchanged content.
- base_blob_sha: Git blob object ID at the target base when one exists.
- source_blob_sha: Git blob object ID at the source commit when one exists.
- evidence_state: verified, unavailable, or not_applicable.

Do not include file content, base64 payloads, binary attachments, credentials, tokens, signing material, or secret-bearing environment values. A path entry is not complete merely because its path is listed.

For deleted entries, record the base identity and set source content fields to null. For added entries, base blob identity is null. For modified entries, both base and source blob identities are required. For unchanged entries, both identities must match.

## 4. Hash and object identity rules

SHA-256 is computed over exact raw bytes, before text decoding, newline conversion, archive recompression, or other normalization. Record the byte count from the same byte stream.

A Git blob SHA is an object identity, not a SHA-256 digest. Keep base_blob_sha, source_blob_sha, and sha256 as separate fields; never copy one into another or label a Git blob ID as SHA-256.

The manifest SHA-256 is computed over a deterministic serialization: stable key ordering, stable entry ordering by normalized path, UTF-8 encoding, and a documented newline policy. The self-hash field is excluded from the bytes being hashed. Any later byte-level change requires recomputation and a new manifest review.

A matching digest proves byte equality for the compared content; it does not prove who produced the content or whether the source is trusted.

## 5. Completeness and unavailable inputs

The entry inventory must be exhaustive for the declared snapshot scope. Reconcile it against the operator-supplied path manifest and the source tree; record expected additions, modifications, deletions, and unchanged paths without silently dropping any category.

If bytes are unavailable, set evidence_state to unavailable, leave size_bytes and sha256 null, and record the reason in a separate exception register. Never invent, infer, reuse, or copy a digest from a filename, prior snapshot, GitHub API metadata, or a different artifact.

An unavailable entry is an explicit blocker, not a zero-byte file and not a successful hash verification. A hash-only manifest cannot make missing binary content available. If any required path is unavailable, the snapshot remains HOLD until the owner supplies the exact bytes or explicitly changes the approved scope.

Do not create a partial "complete" manifest by omitting unresolved paths. Report total expected paths, verified entries, unavailable entries, and excluded entries separately; exclusions require explicit owner approval and rationale.

## 6. Determinism and validation

Before review, validate that:

1. Every path is normalized, unique, repository-relative, and sorted deterministically.
2. Every entry has a valid change value and exact file mode.
3. Byte count and SHA-256 are both present for every verified content entry.
4. No content bytes or prohibited secret values are embedded.
5. Base/source blob identities agree with the corresponding Git tree entries.
6. Added, modified, deleted, and unchanged counts reconcile to the declared inventory.
7. The source commit and tree SHA are full and mutually consistent.
8. The canonical manifest self-hash recomputes exactly.
9. Every unavailable or excluded path is visible in the exception record.
10. The manifest is reviewed against the exact intended source and target base.

A static schema or documentation guard checks wording and structure only. It cannot inspect an operator's local filesystem, establish path completeness, compute hashes for unavailable bytes, or prove that a later push succeeded.

## 7. Post-update reconciliation

Only after a separately authorized snapshot update:

1. Read the destination ref back from GitHub and record its full commit and tree SHAs.
2. Compare the remote tree against the manifest's intended source tree.
3. Verify each path's presence/deletion, mode, byte count, SHA-256 and Git blob identity.
4. Require zero missing, extra, or mismatched paths within the declared scope.
5. Preserve raw comparison output, timestamp, operator and independent reviewer.
6. Keep the gate HOLD if any path, mode, digest, source SHA, or tree SHA differs.

A successful push response, matching commit message, green CI, or matching abbreviated SHA is not reconciliation evidence. This contract does not authorize a push, force-push, PR closure, merge, or release publication.

## 8. Security and retention

The manifest is metadata and may still reveal repository structure. Store it with the same access controls as release evidence. Do not include secrets, private keys, access tokens, passwords, signing certificate contents, or raw logs containing credentials.

Retain the canonical manifest, its SHA-256, the source/target identity, the exception register, and sanitized reconciliation evidence. Keep original binary artifacts in their approved artifact store; do not embed them in the manifest.

## 9. Relationship to release gates

This S5 contract is downstream of source snapshot preparation and upstream of immutable candidate freeze. It does not satisfy Snapshot Reconciliation (#67), Immutable RC (#68), Exact-SHA CI (#69), Signing/Notarization (#70), updater handoff (#71), or S4 evidence intake (#72).

It does not resolve Drift-26 or any unavailable binary input. It does not create a release candidate, run CI, authorize the snapshot push, or grant production GO.

## 10. Current disposition

**HOLD — CONTRACT ONLY. NO POPULATED MANIFEST OR SNAPSHOT RECONCILIATION IS CLAIMED.**

The target base for this Draft PR is GitHub main 05f38baeab3af91d6db30f14f2026d93dfa6e9ab. No local manifest bytes or binary payloads were available to this author. No file hashes were calculated for the operator's local snapshot. No push, build, test execution, CI dispatch, signing, notarization, native acceptance, merge, PR closure, or release authorization was performed.

## 11. Authoring boundary

This slice consists only of this contract and its static Node documentation guard. Keep the PR Open/Draft/HOLD until an operator supplies the complete path inventory, exact source bytes or independently verified Git tree evidence, all required digests, and reviewer acceptance.
