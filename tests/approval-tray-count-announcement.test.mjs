import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/ApprovalTray.tsx', import.meta.url),
  'utf8',
);

test('approval tray pending count is announced as a polite atomic status', () => {
  assert.match(
    source,
    /<span\s+className="badge approval"\s+role="status"\s+aria-live="polite"\s+aria-atomic="true"\s+data-testid="approval-tray-count"/,
  );
  assert.match(source, /const total = approvals\.length \+ harnessPermissions\.length \+ interrupts\.length;/);
  assert.match(source, /\{total\}/);
});

test('approval tray count retains its existing selector and heading placement', () => {
  assert.match(source, /<h2>[\s\S]*data-testid="approval-tray-count"[\s\S]*<\/h2>/);
});
