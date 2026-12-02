# Immutable Release Candidate — Freeze Register and Evidence Contract

Snapshot time: 2026-12-02 12:01 +07
Repository: openbot1/open-bot
Phase: Release Candidate & Go-Live Evidence — Immutable RC
Decision: **HOLD — no immutable release candidate has been created or authorized**

## 1. Purpose and boundary

This slice defines the evidence contract and freeze procedure for one immutable release candidate. It is a preparation register, not a candidate artifact, release tag, build, signing operation, or production authorization. Creating this document or its Draft PR does not freeze source and does not authorize publication.

The predecessor Snapshot Reconciliation slice is PR #67. Its documentation guard was statically reviewed, but its dynamic test and exact-head CI verdict are still pending. This Immutable RC slice remains Draft/HOLD until PR #67 is dynamically verified and its reconciliation evidence is accepted.

## 2. Current source state and freeze blockers

| Item | Current value | Evidence class | Freeze disposition |
|---|---|---|---|
| GitHub main | `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc` | GITHUB-READ-BACK | Commit message identifies snapshot of local `5ee33a1c`; it does not prove byte-identical trees |
| Current local main | `5ee33a1c` | OPERATOR-REPORTED | Local main reported clean; full SHA not newly supplied in this cycle |
| Local tracked tree | 3,992 files; 1,532,490 total lines | OPERATOR-REPORTED | TypeScript under apps + packages: 4,812 files / 1,319,459 lines |
| Local toolchain | Node.js `v24.22.1` | OPERATOR-REPORTED | Must be captured again against the final frozen source |
| Open PR inventory | 36 open; all Draft + HOLD; 0 land-ready | OPERATOR-REPORTED / GitHub status reported | No open PR is integrated merely by existing |
| PR #85 CI | 30 check-runs across two runs: 7 success / 12 failure / 11 cancelled / 0 queued / 0 in progress | GITHUB-ACTIONS-READ-BACK | No complete full-suite pass; Ubuntu shard 2/4 is the only successful full-suite shard |
| PR #91 | Linux-only four-shard full-suite candidate, timeout 355 minutes | GITHUB-READ-BACK | Draft/HOLD; dynamic verification not performed |
| PR #90 | Office-fixture generator CI workaround | GITHUB-READ-BACK | Generates test inputs for ten office fixtures; does not restore original blobs or eight PNGs |
| PR #92 | Correction authored on PR head `09fdb493904c631cb1ba12262e8686b66df4fc3a`; merge commit `242578cd898fb245f554afbbbaa82d04b3548702` is historical only | GITHUB-READ-BACK | The #92 correction remains in current #67 head `df9e2961d12ce786de5ebbd4b591c7ff8a02a17b` as one rebased commit; current #67 no longer depends on the historical merge commit. Its guard test has not been dynamically executed. |
| Drift-26 inventory | 18 binary paths absent from public snapshot: 10 office fixtures + 8 EventLog PNGs | PR #92 dossier / maintainer evidence | Do not claim original bytes or blob identity restored |
| Binary disposition | Maintainer decision: do not push original binary files and do not use Git LFS | OPERATOR-DECIDED | S7 must record the generator substitution for ten test fixtures and explicit disposition of eight PNGs; no byte-identical restoration claim |
| Dynamic verification queue | #49 → #50 → #60 → #61 → #63 → #64 → #65 → #66 | OPERATOR-REPORTED DYNAMIC-READY | Checkout/apply/build/test of fetched PR code remains blocked by the repository execution-risk flag pending explicit owner authorization |
| PR #67 / #68 | #67 current head `df9e2961d12ce786de5ebbd4b591c7ff8a02a17b`; #68 is stacked on that exact head | GITHUB-READ-BACK | Historical merge commit `242578cd898fb245f554afbbbaa82d04b3548702` is not the current #67 head; #92's correction remains as one rebased commit in `df9e2961...`. |

The remote commit message is a snapshot label, not proof that all local paths and bytes are present remotely. Drift-26 explicitly records the ten generated office-fixture inputs and eight EventLog PNGs as absent from the public snapshot. PR #90 is the selected CI-time generator workaround for the ten office test fixtures only. It does not recreate the original ten binary blobs or the eight PNGs.

The maintainer has decided not to push the original binaries and not to move them to Git LFS. Therefore S7 must be a transparent exception/adjudication record: state which ten test fixtures are generated during CI, separately disposition the eight missing PNG evidence files, and preserve the fact that exact byte-level source-tree reconciliation is not achieved. Do not describe the 18 files as restored.

No immutable candidate may be created while the full-suite gate is red/incomplete, the Drift-26 disposition is not formally recorded, the dynamic verification queue is blocked, and the source identity/PR inclusion map is incomplete.

## 3. Candidate identity — mandatory fields

The candidate identity record must contain all of the following before a freeze can be declared:

| Field | Required value | Current disposition |
|---|---|---|
| Candidate version | Exact release version from repository version metadata | UNSET — must be read from final source |
| Candidate source commit | Full 40-character commit SHA | UNSET — current source is not final |
| Candidate Git tree | Full tree SHA | UNSET |
| GitHub main commit | Full 40-character SHA | Current read-back: 75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc |
| Source branch/ref | Exact immutable ref or tag name | UNSET — do not create a tag in this slice |
| Source tree state | Clean working tree, no untracked release inputs | Current local clean state is operator-reported at non-final 5ee33a1c |
| Version metadata | package version, app version, lockstep metadata and release manifest | UNSET — must be captured from final source |
| Dependency lock | Exact lockfile paths and blob hashes | UNSET |
| Build toolchain | Node, package manager, OS image, compiler and signing-tool versions | UNSET |
| PR-to-commit map | Every included PR and exact landed commit/range | Incomplete until the land queue and snapshot reconciliation finish |
| Snapshot sync evidence | Push transaction and complete reconciliation record | 109-entry sync record reported; full reconciliation remains a prerequisite |
| Candidate manifest | Canonical machine-readable manifest and its SHA-256 | NOT CREATED |
| Reviewer | Independent reviewer and approval reference | UNSET |
| Freeze authority | Accountable release owner and dated explicit freeze approval | UNSET |

A short SHA, branch name, mutable tag, PR head, workflow run, commit message or version string alone is not an immutable candidate identity.

## 4. Freeze prerequisites — all mandatory

1. Resolve the current PR #85 full-suite failures and incomplete macOS jobs; the final two-run snapshot is 7 success / 12 failure / 11 cancelled / 0 queued / 0 in progress, not a green full-suite gate.
2. Complete the eight dynamic-ready PRs in order: #49, #50, #60, #61, #63, #64, #65, #66. Each needs its own authorized exact-head verification and accepted full-suite gate; no result transfers across heads.
3. The repository execution-risk flag currently blocks checkout/apply/build/test of fetched PR code for #49–#66. Do not run those operations until the required explicit owner authorization is recorded; static source review is not a dynamic pass.
4. Complete independent review of the corrected #67/#92 snapshot dossier and its guard. Current #67 head is `df9e2961d12ce786de5ebbd4b591c7ff8a02a17b`; historical merge commit `242578cd898fb245f554afbbbaa82d04b3548702` is no longer the current head. The #92 correction remains in `df9e2961...` as one rebased commit, not through that historical merge commit. #68 is stacked on the current #67 head. The #92 guard has not been dynamically executed, and #67 remains Draft/HOLD pending independent exact-head verification and CI disposition. Queued or missing checks are not PASS.
5. Complete snapshot reconciliation after the final landings. Push only with explicit authorization; read back GitHub main and require exact full-SHA equality with the final local main.
6. Verify source tree identity and all path/blob/mode differences. Reconcile all included PR contents and close their PR records only with separate explicit authorization; do not merge them.
7. Capture final version metadata, dependency lockfile hashes, toolchain versions and release configuration from that exact source SHA.
8. Confirm the final tree is clean and no source or release-input changes occur after the freeze point.
9. Obtain independent review of the complete candidate identity and manifest.
10. Obtain explicit release-owner authorization naming the exact full source SHA and candidate manifest hash.

If any prerequisite is missing, failed, stale, blocked, or tied to a different SHA, the candidate remains NOT FROZEN and the release gate remains HOLD.

## 5. Canonical candidate manifest contract

The canonical manifest must be generated from the frozen source and must be immutable once approved. It must record:

- Repository identity and canonical source URL.
- Full source commit SHA and full Git tree SHA.
- Candidate version and all synchronized version metadata.
- Immutable source ref/tag, if one is created by an authorized freeze procedure.
- Complete PR-to-commit inclusion map.
- Every build input path with its Git blob SHA and file mode.
- Dependency lockfile paths and SHA-256 values.
- Build toolchain and environment versions.
- Build commands and configuration identifiers.
- Expected artifact names, target OS/architecture, packaging format and output locations.
- Manifest creation timestamp in UTC and local timezone.
- Manifest SHA-256, author/operator, independent reviewer and approval reference.

Do not put credentials, signing keys, tokens, private environment values or raw secret-bearing logs in the manifest. Reference protected secret identifiers only where required.

The manifest itself must be retained as a release evidence artifact. Recompute and compare its SHA-256 after every transfer; any byte difference invalidates the approved manifest and requires a new review.

## 6. Freeze procedure and mutation rules

1. Start from the final, reconciled GitHub main commit and verify its full SHA and tree SHA.
2. Verify the local checkout is exactly that commit, with a clean tree and no untracked release inputs.
3. Read version metadata and dependency lockfiles from the exact checkout; record their blob hashes.
4. Record the full PR-to-commit map and confirm each included change is present in the source tree.
5. Generate the canonical candidate manifest and compute its SHA-256.
6. Have an independent reviewer verify the source identity, tree, version metadata, lockfiles, PR map and manifest hash.
7. Obtain release-owner authorization naming both the full source SHA and manifest SHA-256.
8. Only then may the authorized operator create the immutable candidate ref or tag. Record the exact ref target and read it back from GitHub.
9. After freeze, prohibit source, dependency, version, workflow, packaging or manifest changes. Any change creates a new candidate identity and invalidates downstream evidence tied to the prior candidate.

This slice does not itself create a Git tag, release object, build artifact, signature, notarization ticket or candidate manifest.

## 7. Downstream gate binding

The next gate is Exact-SHA CI. It must run against the exact frozen candidate SHA, not a branch tip or a later commit. Record workflow run IDs, job IDs, URLs, event, conclusion, timestamps, runner OS, toolchain, command, logs and all skipped-test dispositions.

After Exact-SHA CI, proceed in order:

1. Drift-26 adjudication.
2. Signing and notarization.
3. Native acceptance.
4. Operational/security sign-off.
5. Release-owner GO.

Signing, notarization and native acceptance must bind to the artifact hashes produced from the frozen candidate. A rebuild from a different SHA or changed dependency/toolchain state is a different candidate.

## 8. Stop conditions

Keep the candidate NOT FROZEN and release gate HOLD if:

- Any of the eight dynamic-ready PRs (#49, #50, #60, #61, #63, #64, #65, #66) is unverified, failed, or not reconciled.
- PR #85 full-suite evidence remains failed, cancelled, queued or incomplete.
- PR #67/#92 snapshot reconciliation and the Drift-26 exception record are not accepted.
- Local main and GitHub main differ, or their full SHA/tree identity cannot be reconciled.
- Any PR inclusion, source path, blob, file mode or lockfile hash is unexplained.
- The working tree is dirty or the full source SHA is unavailable.
- Version metadata is inconsistent or not read from the exact candidate source.
- The manifest is missing, mutable, unhashed or not independently reviewed.
- Freeze authority or release-owner approval is absent.
- Any source or release input changes after the proposed freeze.

A stop condition is a blocker, not permission to force-push, rewrite history, bypass a gate, suppress a failure or silently regenerate the manifest.

## 9. Current disposition and next action

**HOLD — NO IMMUTABLE RC EXISTS.** Public GitHub main is `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`; its commit message identifies local snapshot `5ee33a1c`, but Drift-26 records 18 binary paths absent from the public tree. The operator reports local main `5ee33a1c`, clean, 3,992 tracked files and 1,532,490 lines; apps + packages contain 4,812 TypeScript files / 1,319,459 lines, with Node `v24.22.1`.

There are 36 open PRs, all Draft + HOLD, and zero land-ready. PR #85 has 30 check-runs across two runs: 7 success / 12 failure / 11 cancelled / 0 queued / 0 in progress; Ubuntu shard 2/4 is the only successful full-suite shard. PR #91 is the consolidated Linux full-suite candidate with timeout 355 minutes, but remains Draft/HOLD and has no dynamic verification pass. PR #90 generates ten office test fixtures during CI; it does not restore original blobs or eight PNGs. Maintainer decision is no binary push and no Git LFS. PR #92's correction (PR head `09fdb493904c631cb1ba12262e8686b66df4fc3a`) remains in current #67 head `df9e2961d12ce786de5ebbd4b591c7ff8a02a17b` as one rebased commit. The merge commit `242578cd898fb245f554afbbbaa82d04b3548702` is historical only and is not the current #67 head. The #92 guard test has not been dynamically executed.

The dynamic-ready queue #49 → #50 → #60 → #61 → #63 → #64 → #65 → #66 remains blocked from checkout/apply/build/test of fetched PR code by the execution-risk flag. No immutable candidate, source freeze, tag, manifest, signed artifact, notarization ticket or production GO is established.

The immediate next actions are to complete independent review and exact-head CI for #67 at `df9e2961d12ce786de5ebbd4b591c7ff8a02a17b`, then continue the separate acceptance decision. The dependency restack #68 → #69 → #70 → #71 → #72 was completed in order during Cycle 00:08 +07 (2026-12-03); no further restack is required by this dossier refresh. S7 must document the approved non-binary disposition: CI-time generation for ten office test fixtures and explicit disposition of the eight missing PNGs, without claiming byte-identical restoration. Only after the source and CI gates are accepted can signing/notarization and artifact-bound updater/native acceptance proceed.

## 10. Authoring and verification boundary

This PR was authored through GitHub source APIs from the #67 topic branch. The current public main read-back is 75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc. The author did not access the operator's local filesystem or the 109-entry sync artifact, execute tests, build, typecheck, CI, create a candidate tag, generate artifacts, sign, notarize, or perform native acceptance. Static guard source comparison is not test execution. All local state and gate results are attributed to the operator unless explicitly marked GITHUB-READ-BACK.
