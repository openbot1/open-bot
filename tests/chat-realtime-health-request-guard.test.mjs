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
  assert.doesNotMatch(
    CHAT,
    /rtHealthBotIdRef\.current\s*=\s*bot\?\.id/,
    'render attempts must not publish a health owner before the bot switch commits',
  );
  const ownerEffect = CHAT.indexOf(
    'useLayoutEffect(() => {\n    // Health-response ownership changes only after React commits the selected bot.\n    rtHealthBotIdRef.current = renderedBotId;',
  );
  assert.ok(ownerEffect >= 0, 'health owner follows the committed selected bot in a layout effect');
  const ownerEffectEnd = CHAT.indexOf('}, [renderedBotId]);', ownerEffect);
  assert.ok(ownerEffectEnd > ownerEffect, 'health owner is updated only for committed bot identity changes');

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
