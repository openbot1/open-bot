import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dossier = fs.readFileSync(
  path.join(here, '..', 'docs', 'ops', 'SNAPSHOT-RECONCILIATION.md'),
  'utf8',
);

test('1. Current source identities and attribution are explicit', () => {
  assert.ok(dossier.includes('5ee33a1c'));
  assert.ok(dossier.includes('2,235'));
  assert.ok(dossier.includes('3,992'));
  assert.ok(dossier.includes('1,532,490'));
  assert.ok(dossier.includes('75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc'));
  assert.ok(dossier.includes('The local full 40-character commit SHA was not supplied'));
  assert.ok(dossier.includes('Operator-verified local repository'));
});

test('2. All ten office fixture paths are enumerated exactly', () => {
  for (const file of [
    'read-file-v087-sample.docx',
    'read-file-v087-sample.pdf',
    'read-file-v087-sample.xlsx',
    'read-file-v087-scanned.pdf',
    'read-file-v087-corrupt.pdf',
    'read-file-v087-corrupt.docx',
    'read-file-v087-corrupt.xlsx',
    'read-file-v087-encrypted.pdf',
    'read-file-v087-encrypted.docx',
    'read-file-v087-encrypted.xlsx',
  ]) {
    assert.ok(dossier.includes(`tests/fixtures/${file}`), `missing office path: ${file}`);
  }
});

test('3. All eight EventLog PNG paths are enumerated exactly', () => {
  for (const file of [
    'docs/smoke-eventlog-v092b/01-eventlog-empty.png',
    'docs/smoke-eventlog-v092b/02-eventlog-filled.png',
    'docs/smoke-eventlog-v092b/03-eventlog-livetil.png',
    'docs/smoke-eventlog-v093b/01-paging-first-page.png',
    'docs/smoke-eventlog-v093b/02-paging-all-loaded.png',
    'docs/smoke-eventlog-v093b/03-bot-switched.png',
    'docs/smoke-eventlog-v093b/04-live-tail.png',
    'docs/smoke-eventlog-v093b/05-after-resync.png',
  ]) {
    assert.ok(dossier.includes(file), `missing screenshot path: ${file}`);
  }
  assert.ok(dossier.includes('10 office fixtures + 8 PNG screenshots = 18 binary files'));
  assert.ok(dossier.includes('do not silently “correct” its spelling'));
});

test('4. Snapshot transport root cause is distinguished from runtime dependencies', () => {
  assert.ok(dossier.includes('push_files'));
  assert.ok(dossier.includes('UTF-8 text file content'));
  assert.ok(dossier.includes('did not preserve binary file bytes'));
  assert.ok(dossier.includes('not evidence that the local files were deleted'));
  assert.ok(dossier.includes('or that the office reader libraries caused the original ENOENT errors.'));
});

test('5. PR #90 is accurately bounded as office-fixture CI containment', () => {
  assert.ok(dossier.includes('PR #90'));
  assert.ok(dossier.includes('gen-office-v087.py'));
  assert.ok(dossier.includes('openpyxl==3.1.5'));
  assert.ok(dossier.includes('Pillow==11.0.0'));
  assert.ok(dossier.includes('pikepdf==9.5.2'));
  assert.ok(dossier.includes('msoffcrypto-tool==5.4.2'));
  assert.ok(dossier.includes('does **not** restore the ten binary blobs to public'));
  assert.ok(dossier.includes('does **not** restore the eight EventLog PNG screenshots'));
  assert.ok(dossier.includes('9ecf787e6ae97d522fec4550c4dbc498895ff6f3'));
});

test('6. PR #90 rebase is conditional on #91 actually landing', () => {
  assert.ok(dossier.includes('PR #91'));
  assert.ok(dossier.includes('221bde1ba6ea8d9a7abda6d7f3f416fcb12b9d69'));
  assert.ok(dossier.includes('Wait until #91 is actually merged into'));
  assert.ok(dossier.includes('Replay only #90\'s own office-fixture generation change'));
  assert.ok(dossier.includes('do not reintroduce a duplicate copy of #88'));
  assert.ok(dossier.includes('keep Draft + HOLD'));
});

test('7. Durable binary restoration requires original bytes and a branch PR', () => {
  assert.ok(dossier.includes('exact original binary bytes'));
  assert.ok(dossier.includes('binary-capable Git transport'));
  assert.ok(dossier.includes('dedicated topic branch and a normal pull request'));
  assert.ok(dossier.includes('operator must supply/provide access to the exact local blobs'));
  assert.ok(dossier.includes('No direct commit or push to `main` is permitted.'));
  assert.ok(dossier.includes('All 18 paths exist on public'));
  assert.ok(dossier.includes('remote blob SHA matches the corresponding local blob SHA'));
});

test('8. Downstream gate sequence and HOLD boundary are complete', () => {
  for (const gate of [
    '#67 — Snapshot Reconciliation',
    '#68 — Immutable Release Candidate',
    '#69 — Exact-SHA CI',
    'S7 — Drift-26 actual-byte adjudication',
    '#70 — Signing and notarization',
    '#71 — Update discovery and manual handoff',
    '#72 — S4 post-artifact evidence intake',
    '#75 — S8 native artifact acceptance',
    '#76 — S9 secure updater installation contract',
    '#62 — Final Go-Live Acceptance',
  ]) {
    assert.ok(dossier.includes(gate), `missing gate: ${gate}`);
  }
  assert.ok(dossier.includes('PR #91 is parallel CI containment'));
  assert.ok(dossier.includes('PRs #49–#66 remain outside this work'));
  assert.ok(dossier.includes('Keep the release gate **HOLD**'));
});

test('9. Authoring boundary does not claim local access or execution', () => {
  assert.ok(dossier.includes('GitHub APIs only'));
  assert.ok(dossier.includes('did not access the operator\'s local filesystem or original binary bytes'));
  assert.ok(dossier.includes('No checkout, build, typecheck, test process, YAML parse, binary transfer'));
  assert.ok(dossier.includes('Static source inspection is not test execution.'));
});
