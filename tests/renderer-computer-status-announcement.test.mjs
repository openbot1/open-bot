import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(root, 'apps', 'desktop', 'src', 'renderer', 'components', 'ComputerStatusPanel.tsx'),
  'utf8',
);

test('computer quota summary is a polite atomic status announcement', () => {
  const statusNode = source.match(/<span\b(?=[^>]*role="status")[^>]*>/)?.[0];
  assert.ok(statusNode, 'quota status element remains present');
  assert.match(statusNode, /\bdata-testid=/);
  assert.match(statusNode, /\baria-live="polite"/);
  assert.match(statusNode, /\baria-atomic="true"/);
});

test('computer status load failures are exposed as alerts', () => {
  assert.match(source, /<p className="error" role="alert">\{error\}<\/p>/);
});

test('the existing OK / warning / over-quota mapping is preserved', () => {
  assert.match(source, /status\.status === 'ok'/);
  assert.match(source, /status\.status === 'warn'/);
  assert.match(source, /computerStatus\.statusOk/);
  assert.match(source, /computerStatus\.statusWarn/);
  assert.match(source, /computerStatus\.statusOver/);
});
