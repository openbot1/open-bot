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

test('MCP elicitation alert exposes its localized title and originating request context', () => {
  assert.match(source, /const headingId = useId\(\)/);
  assert.match(source, /const requestContextId = useId\(\)/);
  assert.match(source, /const messageId = useId\(\)/);
  assert.match(source, /role="alert" aria-labelledby=\{headingId\}/);
  assert.match(source, /aria-describedby=\{.*requestContextId.*messageId/s);
  assert.match(source, /<h3 id=\{headingId\}>\{t\('elicitation\.title'\)\}<\/h3>/);
  assert.match(source, /<p id=\{requestContextId\} className="hint"/);
  assert.match(source, /<p id=\{messageId\}[^>]*>\{request\.message\}<\/p>/);
});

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
