import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHAT = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/ChatView.tsx'),
  'utf8',
);

test('realtime health snapshots cannot cross bot identity or outlive the Chat subscription', () => {
  assert.ok(CHAT.includes('const rtHealthRequestGeneration = useRef(0);'));
  assert.ok(CHAT.includes('const rtHealthBotIdRef = useRef(bot?.id ?? null);'));
  assert.ok(CHAT.includes('rtHealthBotIdRef.current = bot?.id ?? null;'));

  const start = CHAT.indexOf('const refreshRtHealth = async () => {');
  const end = CHAT.indexOf('\n  };', start);
  assert.ok(start >= 0 && end > start, 'realtime health loader exists');
  const loader = CHAT.slice(start, end);
  assert.match(loader, /const botId = bot\?\.id/);
  assert.match(loader, /const requestId = \+\+rtHealthRequestGeneration\.current/);
  assert.match(loader, /rtHealthRequestGeneration\.current === requestId && rtHealthBotIdRef\.current === botId/);
  assert.match(loader, /const res = await window\.openBot\.voiceRealtimeHealth\(botId\)/);
  assert.match(loader, /if \(!isCurrent\(\)\) return;/);
  assert.match(loader, /setRtHealth\(/);
  assert.match(loader, /setRtSessionId\(/);
  assert.match(loader, /setRtBargeInStats\(/);

  const cleanup = CHAT.indexOf('rtHealthRequestGeneration.current += 1;');
  const unsubscribe = CHAT.indexOf('offTranscript();', cleanup);
  assert.ok(cleanup >= 0 && unsubscribe > cleanup,
    'bot subscription cleanup invalidates an outstanding health request before removing listeners');
});
