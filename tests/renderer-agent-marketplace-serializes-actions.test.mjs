import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Agent Marketplace serializes all template/install/uninstall/publish actions', () => {
  assert.ok(source.includes('const actionInFlight = useRef(false)'));
  assert.ok(source.includes('actionInFlight.current = true;'));
  assert.ok(source.includes('actionInFlight.current = false;'));
  assert.ok(source.includes('if (!mountedRef.current || actionInFlight.current) return;'));
});

test('Agent Marketplace actions guard late success/error and busy-state updates after unmount', () => {
  assert.ok(source.includes('await window.openBot.createBot({'));
  assert.ok(source.includes('await window.openBot.installMarketplace(entry.id);'));
  assert.ok(source.includes('await window.openBot.uninstallMarketplace(entry.id);'));
  assert.ok(source.includes('await window.openBot.publishAgent(bot.id, {'));
  assert.ok(source.includes('if (!mountedRef.current) return;'));
  assert.ok(source.includes('if (mountedRef.current) setBusyId(null)'));
});

test('Agent Marketplace all install/publish controls respect the shared busy slot', () => {
  assert.ok(source.includes('disabled={busyId !== null}'));
  assert.ok(source.includes('disabled={!publishBotId || busyId !== null}'));
});

test('Agent Marketplace retains parent catalog request guard and preview modal keyboard handling', () => {
  assert.ok(source.includes('requestId !== catalogLoadGeneration.current'));
  assert.ok(source.includes('role="dialog"'));
  assert.ok(source.includes('previewCloseRef.current?.focus()'));
  assert.ok(source.includes('canRestoreFocus(opener)'));
});
