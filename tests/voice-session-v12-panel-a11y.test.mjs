import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/VoiceSessionV12Panel.tsx', import.meta.url),
  'utf8',
);

test('voice v12 panel exposes a named region through its visible heading', () => {
  assert.ok(source.includes("import { useCallback, useId } from 'react';"));
  assert.ok(source.includes('const panelHeadingId = useId();'));
  assert.ok(source.includes('<section className="voice-v12-panel" aria-labelledby={panelHeadingId}>'));
  assert.ok(source.includes("<h2 id={panelHeadingId}>{t('voice.realtime.v12.title')}</h2>"));
});

test('voice v12 icon-only back control has a localized accessible name', () => {
  assert.ok(source.includes("aria-label={t('mcp.back')}"));
  assert.ok(source.includes('className="voice-v12-panel__back" aria-label='));
});
