# S7 — Binary Evidence Intake Protocol

Status: procedure only. S7 remains OPEN / HOLD until every Drift-26 path has an evidence-backed disposition.

## Purpose

Define a reproducible, reviewable way to supply and adjudicate the original bytes for the 18 paths inventoried in the S7 register. This protocol does not claim that any missing bytes have been recovered and does not authorize a substitute to be treated as an original.

## Evidence classes

Record one state per path; do not collapse these states:

- `ORIGINAL_RECOVERED`: exact original bytes were supplied and independently identified.
- `SUBSTITUTE_ONLY`: a generated or reconstructed file exists, but original identity is not established.
- `NOT_AVAILABLE_OWNER_DECISION_PENDING`: original bytes are absent and Huy has not approved retirement.
- `RETIRED_NOT_AVAILABLE`: Huy explicitly approved retirement and every dependent reference has been updated.
- `UNRESOLVED`: evidence is incomplete, contradictory, or cannot be tied to the candidate tree.

A path is not reconciled merely because a file with the same name exists.

## Approved intake sequence

1. Use a dedicated, access-controlled binary-capable transfer or branch/PR. Do not paste binary data into issue comments, commit secrets, or use public third-party file hosts.
2. Preserve the original filename and relative repository path. Do not recompress, resave, optimize, convert, regenerate, or normalize line endings of binary evidence.
3. Supply a manifest with one row per path: relative path, source/provenance, byte length, SHA-256 of the supplied bytes, expected Git blob ID if known, transfer reference, and proposed disposition.
4. Have a second reviewer independently hash the received bytes before any repository write. A mismatch means STOP; do not choose one value silently.
5. Add recovered originals only on a dedicated topic branch and PR. Keep the PR Draft + HOLD until path inventory, byte lengths, SHA-256 values, Git blob IDs, and dependent references have been independently checked.
6. Compare the resulting repository blob to the supplied bytes. Record the exact candidate commit SHA and the Git blob identity; do not infer either from a filename or a screenshot.
7. For retirement, require Huy's explicit per-path decision and update every dependent link, test, README, and evidence summary to say NOT AVAILABLE. Do not delete or rewrite references based on an assumed decision.

## Hash and identity rules

- SHA-256 must be computed from the exact received byte stream, not a rendered preview.
- A Git blob ID is a separate identity. Compute/obtain it from the exact repository blob; do not substitute the SHA-256 value for it.
- Record byte length and both identities together with the candidate commit SHA.
- If Git LFS is involved, distinguish the pointer blob from the referenced LFS object and record both identities and sizes. A pointer alone is not the original payload.
- A hash proves byte identity relative to the supplied input; it does not prove provenance or owner approval. Provenance and disposition must be recorded separately.

## Path-level acceptance

Apply the following independently to all 18 entries in `docs/ops/S7-DRIFT-26-ADJUDICATION.md`:

- Ten office fixtures: compare the original approved bytes against the CI-generated substitute. Keep `SUBSTITUTE_ONLY` until exact original bytes and identities are available; do not infer equivalence from tests passing.
- Eight EventLog PNGs: require either exact-original recovery or Huy's explicit `RETIRED_NOT_AVAILABLE` decision with all dependent references updated. Synthetic screenshots are not recovery.
- Any missing manifest field, hash mismatch, unverified provenance, absent owner decision, or stale reference keeps that path unresolved.

## Required final evidence packet

The S7 packet must contain:

1. The exact source/candidate commit SHA and the 18-path manifest.
2. For every recovered path: byte length, SHA-256, Git blob ID, provenance, and independent reviewer.
3. For every retired path: Huy's explicit decision and the list of updated dependent references.
4. A final inventory showing zero unresolved paths, plus independent review of all 18 entries.
5. A clear disposition of any CI-generated substitute that remains non-identical to its original.

S7 is **ACCEPTED** only after all 18 paths have completed, evidence-backed dispositions and the exact candidate tree has been rechecked. Until then S7 remains **OPEN / HOLD** and S8/S9 cannot treat this protocol as satisfying their dependency.

## Boundary

This document is an intake protocol only. It contains no recovered binary assets, no fabricated hashes, no PNG retirement decision, and no assertion that Drift-26 is reconciled. GitHub-only authoring; no binary comparison, test, build, typecheck, or CI execution was performed by the author.

**Draft + HOLD — NOT LAND-READY.**
