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
  'ComputersView.tsx',
);

test('ComputersView announces auto-shed completion as a polite atomic status', () => {
  const source = fs.readFileSync(COMPONENT, 'utf8');
  const notice = source.match(
    /\{shedMessage && \(\s*<p([^>]*)>\s*\{shedMessage\}\s*<\/p>\s*\)\}/,
  );

  assert.ok(notice, 'auto-shed completion message remains rendered');
  assert.match(notice[1], /\brole="status"/, 'completion message has status semantics');
  assert.match(notice[1], /\baria-live="polite"/, 'completion is announced politely');
  assert.match(notice[1], /\baria-atomic="true"/, 'the complete message is announced atomically');
  assert.match(
    source,
    /setShedMessage\(t\('computers\.shedDone', \{ count: result\.paused\.length \}\)\)/,
    'the existing localized result and paused count are preserved',
  );
  assert.match(
    source,
    /\{actionError && <p role="alert">\{actionError\}<\/p>\}/,
    'action failures retain their assertive alert semantics',
  );
});
