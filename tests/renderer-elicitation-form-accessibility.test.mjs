import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(
  path.join(root, 'apps/desktop/src/renderer/components/ElicitationModal.tsx'),
  'utf8',
);

test('MCP elicitation scalar fields expose explicit label-control associations', () => {
  assert.match(source, /import \{ useId, useState \} from 'react'/);
  assert.match(source, /const fieldIdPrefix = useId\(\)/);
  assert.match(source, /const fieldId = `\$\{fieldIdPrefix\}-field-\$\{fieldIndex\}`/);
  assert.match(source, /<label htmlFor=\{fieldId\} id=\{fieldLabelId\}/);
  assert.match(source, /<input\s+id=\{fieldId\}\s+type="checkbox"/);
  assert.match(source, /<select\s+id=\{fieldId\}/);
  assert.match(source, /<input\s+id=\{fieldId\}\s+type="number"/);
  assert.match(source, /<input\s+id=\{fieldId\}\s+type="text"/);
});

test('MCP elicitation multi-select fields expose a named checkbox group', () => {
  assert.match(source, /role="group" aria-labelledby=\{fieldLabelId\}/);
  assert.match(source, /<span id=\{fieldLabelId\}/);
  assert.match(source, /id=\{\`\$\{fieldId\}-option-\$\{optionIndex\}\`\}/);
  assert.match(source, /<label key=\{opt\}[^>]*>\s*<input[\s\S]*?type="checkbox"/);
});

test('MCP elicitation descriptions and validation errors are announced', () => {
  assert.match(source, /aria-describedby=\{descriptionId\}/);
  assert.match(source, /<p id=\{descriptionId\} className="hint"/);
  assert.match(source, /<p role="alert"[^>]*>\{error\}<\/p>/);
});
