import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const setup = readFileSync(new URL('../.github/scripts/generate-office-test-fixtures.sh', import.meta.url), 'utf8');

test('Linux CI generates office fixtures before running the full suite', () => {
  assert.match(workflow, /name: Generate office-document test fixtures\n\s+if: runner\.os == 'Linux'\n\s+run: bash \.github\/scripts\/generate-office-test-fixtures\.sh/);
  assert.match(setup, /tests\/fixtures\/gen-office-v087\.py/);
  assert.match(setup, /libreoffice-writer/);
  for (const fixture of ['read-file-v087-sample.pdf', 'read-file-v087-sample.docx', 'read-file-v087-sample.xlsx', 'read-file-v087-encrypted.pdf']) {
    assert.ok(setup.includes(fixture), `fixture check must include ${fixture}`);
  }
});
