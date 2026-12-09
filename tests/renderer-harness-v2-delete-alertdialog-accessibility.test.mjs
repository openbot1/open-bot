import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(
  path.join(here, '../apps/desktop/src/renderer/components/HarnessV2View.tsx'),
  'utf8',
);

test('Harness v2 delete alertdialog exposes its localized question as its accessible name', () => {
  const dialog = source.match(
    /<div className="confirm-box" role="alertdialog" aria-labelledby="([^"]+)">([\s\S]*?)<\/div>/,
  );
  assert.ok(dialog, 'delete confirmation remains an alertdialog with a labelled-by reference');

  const titleId = dialog[1];
  const content = dialog[2];
  assert.match(
    content,
    new RegExp('<p id="' + titleId + '">\\s*\\{t\\(\'harness2\\.deleteConfirm\''),
    'the referenced element contains the localized confirmation question',
  );
  assert.match(content, /name: deleteTarget\.name/, 'the question still identifies the selected routine');
  assert.match(content, /t\('harness2\.delete'\)/, 'the destructive action remains localized');
  assert.match(content, /t\('harness2\.cancel'\)/, 'the cancel action remains localized');
});
