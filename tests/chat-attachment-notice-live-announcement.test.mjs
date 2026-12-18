import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ChatView.tsx', import.meta.url),
  'utf8',
);

test('attachment validation notices are announced as atomic alerts', () => {
  const notice = source.match(
    /<div(?=[^>]*data-testid="attach-notice")[^>]*>[\s\S]*?<\/div>/,
  )?.[0];

  assert.ok(notice, 'attachment notice is present');
  assert.match(notice, /role="alert"/);
  assert.match(notice, /aria-atomic="true"/);
});
