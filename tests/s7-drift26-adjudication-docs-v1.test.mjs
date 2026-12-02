import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registerPath = path.join(repoRoot, 'docs/ops/S7-DRIFT-26-ADJUDICATION.md');

test('S7 register accounts for all 18 Drift-26 paths without claiming reconciliation', () => {
  const register = fs.readFileSync(registerPath, 'utf8');
  const expectedPaths = [
    'tests/fixtures/read-file-v087-sample.docx',
    'tests/fixtures/read-file-v087-sample.pdf',
    'tests/fixtures/read-file-v087-sample.xlsx',
    'tests/fixtures/read-file-v087-scanned.pdf',
    'tests/fixtures/read-file-v087-corrupt.pdf',
    'tests/fixtures/read-file-v087-corrupt.docx',
    'tests/fixtures/read-file-v087-corrupt.xlsx',
    'tests/fixtures/read-file-v087-encrypted.pdf',
    'tests/fixtures/read-file-v087-encrypted.docx',
    'tests/fixtures/read-file-v087-encrypted.xlsx',
    'docs/smoke-eventlog-v092b/01-eventlog-empty.png',
    'docs/smoke-eventlog-v092b/02-eventlog-filled.png',
    'docs/smoke-eventlog-v092b/03-eventlog-livetil.png',
    'docs/smoke-eventlog-v093b/01-paging-first-page.png',
    'docs/smoke-eventlog-v093b/02-paging-all-loaded.png',
    'docs/smoke-eventlog-v093b/03-bot-switched.png',
    'docs/smoke-eventlog-v093b/04-live-tail.png',
    'docs/smoke-eventlog-v093b/05-after-resync.png',
  ];

  assert.equal(expectedPaths.length, 18);
  for (const filePath of expectedPaths) {
    assert.ok(register.includes('`' + filePath + '`'), filePath);
  }
  assert.ok(register.includes('CI-generated substitutes'));
  assert.ok(register.includes('original bytes/blob not restored'));
  assert.ok(register.includes('Required owner disposition'));
  assert.ok(register.includes('S7 OPEN / HOLD'));
  assert.ok(register.includes('NOT LAND-READY'));
});
