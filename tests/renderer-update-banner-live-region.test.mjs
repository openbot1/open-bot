import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/UpdateBanner.tsx'),
  'utf8',
);

test('optional update availability is announced politely as an atomic status', () => {
  assert.match(
    VIEW,
    /role=\{required \? 'alert' : 'status'\}/,
    'policy-required updates remain alerts while optional updates use status semantics',
  );
  assert.match(
    VIEW,
    /aria-live=\{required \? 'assertive' : 'polite'\}/,
    'optional update announcements do not interrupt; mandatory updates remain assertive',
  );
  assert.match(VIEW, /aria-atomic="true"/, 'the complete update notice is announced together');
});

test('update actions and required-policy behavior remain present', () => {
  assert.match(VIEW, /onOpenDownload\(status\.htmlUrl as string\)/);
  assert.match(VIEW, /onCheckAgain/);
  assert.match(VIEW, /!required &&/);
  assert.match(VIEW, /requiredHint/);
});
