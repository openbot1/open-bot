import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = path.join(
  REPO,
  'apps',
  'desktop',
  'src',
  'renderer',
  'components',
  'TraceView.tsx',
);

test('TraceView announces list and detail load errors assertively', () => {
  const source = fs.readFileSync(COMPONENT, 'utf8');
  assert.match(
    source,
    /\{error && <p className="error" role="alert" data-testid="trace-load-error">\{error\}<\/p>\}/,
    'the shared load error is an alert',
  );
  assert.match(source, /setError\(t\('trace\.unavailable'\)\)/, 'missing list IPC is reported');
  assert.match(source, /setError\(t\('trace\.notFound'\)\)/, 'missing trace detail is reported');
  assert.match(source, /setError\(e instanceof Error \? e\.message : t\('trace\.loadError'\)\)/, 'async failures preserve their original message or localized fallback');
  assert.match(source, /onClick=\{\(\) => void loadList\(\)\}/, 'manual list refresh remains available');
  assert.match(source, /onClick=\{\(\) => void openTrace\(selected\.traceId\)\}/, 'detail refresh remains available');
});
