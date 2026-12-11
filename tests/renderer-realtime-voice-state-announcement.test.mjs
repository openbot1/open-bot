import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = readFileSync(
  path.join(ROOT, 'apps/desktop/src/renderer/components/RealtimeVoicePanel.tsx'),
  'utf8',
);

function realtimeStateStatus() {
  const start = SOURCE.indexOf('data-testid="realtime-state"');
  assert.notEqual(start, -1, 'realtime state indicator remains present');
  const end = SOURCE.indexOf('</span>', start);
  assert.notEqual(end, -1, 'realtime state indicator remains a span');
  return SOURCE.slice(start, end);
}

test('realtime voice state changes are announced through a polite atomic status region', () => {
  const status = realtimeStateStatus();
  assert.match(status, /role="status"/);
  assert.match(status, /aria-live="polite"/);
  assert.match(status, /aria-atomic="true"/);
});

test('realtime transcript stays outside the live status announcement region', () => {
  const start = SOURCE.indexOf('<div data-testid="realtime-transcript">');
  assert.notEqual(start, -1, 'realtime transcript remains present');
  const end = SOURCE.indexOf('</div>', start);
  assert.notEqual(end, -1, 'realtime transcript container remains closed');
  const transcript = SOURCE.slice(start, end);
  assert.equal(transcript.includes('aria-live='), false);
  assert.equal(transcript.includes('role="log"'), false);
});
