import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
  path.join(root, 'apps', 'desktop', 'src', 'renderer', 'components', 'EventLogView.tsx'),
  'utf8',
);

test('the event log connection indicator is a polite atomic status', () => {
  const statusNode = source.match(/<span\b(?=[^>]*data-testid="eventlog-live-status")[^>]*>/)?.[0];
  assert.ok(statusNode, 'live connection status remains present');
  assert.match(statusNode, /\brole="status"/);
  assert.match(statusNode, /\baria-live="polite"/);
  assert.match(statusNode, /\baria-atomic="true"/);
});

test('the live indicator continues to reflect connected and reconnecting states', () => {
  assert.match(source, /liveConnected \? t\('eventlog\.liveConnected'\) : t\('eventlog\.liveReconnecting'\)/);
});
