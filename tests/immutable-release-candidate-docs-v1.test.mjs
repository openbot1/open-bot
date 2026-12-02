import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dossier = fs.readFileSync(
  path.join(here, '..', 'docs', 'ops', 'IMMUTABLE-RELEASE-CANDIDATE.md'),
  'utf8',
);

test('1. Immutable RC slice is preparation only and HOLD', () => {
  assert.ok(dossier.includes('Immutable Release Candidate'));
  assert.ok(dossier.includes('Decision: **HOLD — no immutable release candidate has been created or authorized**'));
  assert.ok(dossier.includes('does not freeze source'));
  assert.ok(dossier.includes('does not authorize publication'));
});

test('2. Snapshot predecessor is explicit and dynamically pending', () => {
  assert.ok(dossier.includes('predecessor Snapshot Reconciliation slice is PR #67'));
  assert.ok(dossier.includes('dynamic test and exact-head CI verdict are still pending'));
  assert.ok(dossier.includes('remains Draft/HOLD'));
});

test('3. Current remote and local source identities are not conflated', () => {
  assert.ok(dossier.includes('75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc'));
  assert.ok(dossier.includes('5ee33a1c'));
  assert.ok(dossier.includes('3,992 files; 1,532,490 total lines'));
  assert.ok(dossier.includes('4,812 files / 1,319,459 lines'));
  assert.ok(dossier.includes('Node.js `v24.22.1`'));
  assert.ok(dossier.includes('36 open; all Draft + HOLD; 0 land-ready'));
  assert.ok(dossier.includes('18 binary paths absent from public snapshot'));
});

test('4. PR45 gate failures and pending rerun are preserved', () => {
  assert.ok(dossier.includes('PR #85 CI'));
  assert.ok(dossier.includes('7 success / 12 failure / 11 cancelled / 0 queued / 0 in progress'));
  assert.ok(dossier.includes('Ubuntu shard 2/4 is the only successful full-suite shard'));
});

test('5. Remaining land queue is ordered and needs individual gates', () => {
  assert.ok(dossier.includes('#49 → #50 → #60 → #61 → #63 → #64 → #65 → #66'));
  assert.ok(dossier.includes('Each needs its own authorized exact-head verification and accepted full-suite gate'));
});

test('6. Open PR inventory is not treated as integrated source', () => {
  assert.ok(dossier.includes('36 open; all Draft + HOLD; 0 land-ready'));
  assert.ok(dossier.includes('No open PR is integrated merely by existing'));
});

test('7. Candidate identity requires full commit and tree identity', () => {
  assert.ok(dossier.includes('Candidate source commit'));
  assert.ok(dossier.includes('Full 40-character commit SHA'));
  assert.ok(dossier.includes('Candidate Git tree'));
  assert.ok(dossier.includes('Full tree SHA'));
  assert.ok(dossier.includes('A short SHA, branch name, mutable tag, PR head'));
});

test('8. Missing candidate fields are explicitly unset', () => {
  assert.ok(dossier.includes('Candidate version'));
  assert.ok(dossier.includes('UNSET — must be read from final source'));
  assert.ok(dossier.includes('Candidate manifest'));
  assert.ok(dossier.includes('NOT CREATED'));
  assert.ok(dossier.includes('Freeze authority'));
});

test('9. Freeze prerequisites require all source and gate work', () => {
  assert.ok(dossier.includes('## 4. Freeze prerequisites — all mandatory'));
  assert.ok(dossier.includes('Resolve the current PR #85 full-suite failures and incomplete macOS jobs'));
  assert.ok(dossier.includes('Complete the eight dynamic-ready PRs in order'));
  assert.ok(dossier.includes('repository execution-risk flag currently blocks checkout/apply/build/test'));
  assert.ok(dossier.includes('require exact full-SHA equality'));
  assert.ok(dossier.includes('Obtain explicit release-owner authorization'));
});

test('10. Canonical manifest is complete, hashed and secret-safe', () => {
  assert.ok(dossier.includes('## 5. Canonical candidate manifest contract'));
  assert.ok(dossier.includes('Full source commit SHA and full Git tree SHA'));
  assert.ok(dossier.includes('Every build input path with its Git blob SHA and file mode'));
  assert.ok(dossier.includes('Manifest SHA-256'));
  assert.ok(dossier.includes('Do not put credentials, signing keys, tokens'));
  assert.ok(dossier.includes('Recompute and compare its SHA-256 after every transfer'));
});

test('11. Freeze procedure prohibits post-freeze mutation', () => {
  assert.ok(dossier.includes('## 6. Freeze procedure and mutation rules'));
  assert.ok(dossier.includes('Obtain release-owner authorization'));
  assert.ok(dossier.includes('Only then may the authorized operator create the immutable candidate ref or tag'));
  assert.ok(dossier.includes('Any change creates a new candidate identity'));
  assert.ok(dossier.includes('does not itself create a Git tag'));
});

test('12. Exact-SHA CI and downstream gates are ordered', () => {
  assert.ok(dossier.includes('The next gate is Exact-SHA CI'));
  assert.ok(dossier.includes('exact frozen candidate SHA'));
  assert.ok(dossier.includes('Drift-26 adjudication'));
  assert.ok(dossier.includes('Signing and notarization'));
  assert.ok(dossier.includes('Native acceptance'));
  assert.ok(dossier.includes('Operational/security sign-off'));
  assert.ok(dossier.includes('Release-owner GO'));
});

test('13. Stop conditions preserve HOLD', () => {
  assert.ok(dossier.includes('## 8. Stop conditions'));
  assert.ok(dossier.includes('candidate NOT FROZEN and release gate HOLD'));
  assert.ok(dossier.includes('working tree is dirty'));
  assert.ok(dossier.includes('manifest is missing, mutable, unhashed'));
  assert.ok(dossier.includes('Freeze authority or release-owner approval is absent'));
  assert.ok(dossier.includes('not permission to force-push'));
});

test('14. Current disposition confirms no candidate exists', () => {
  assert.ok(dossier.includes('**HOLD — NO IMMUTABLE RC EXISTS.**'));
  assert.ok(dossier.includes('Candidate version'));
  assert.ok(dossier.includes('UNSET — must be read from final source'));
  assert.ok(dossier.includes('Candidate source commit'));
  assert.ok(dossier.includes('Candidate Git tree'));
  assert.ok(dossier.includes('36 open PRs, all Draft + HOLD'));
  assert.ok(dossier.includes('Maintainer decision is no binary push and no Git LFS'));
  assert.ok(dossier.includes('The #92 correction remains in current #67 head `df9e2961d12ce786de5ebbd4b591c7ff8a02a17b` as one rebased commit'));
});

test('15. Authoring and execution boundaries are explicit', () => {
  assert.ok(dossier.includes('authored through GitHub source APIs'));
  assert.ok(dossier.includes('did not access the operator\'s local filesystem'));
  assert.ok(dossier.includes('execute tests, build, typecheck, CI'));
  assert.ok(dossier.includes('Static guard source comparison is not test execution.'));
});

 
test('16. Current #67 identity and completed dependency restack are literal', () => {
  assert.ok(dossier.includes('#67 current head `df9e2961d12ce786de5ebbd4b591c7ff8a02a17b`'));
  assert.ok(dossier.includes('historical merge commit `242578cd898fb245f554afbbbaa82d04b3548702` is no longer the current head'));
  assert.ok(dossier.includes('one rebased commit, not through that historical merge commit'));
  assert.ok(dossier.includes('dependency restack #68 → #69 → #70 → #71 → #72 was completed in order during Cycle 00:08 +07'));
});
