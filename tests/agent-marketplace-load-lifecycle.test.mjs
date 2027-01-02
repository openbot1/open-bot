import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('Agent Marketplace catalog refresh is last-request-wins and preserves loaded-view semantics', () => {
  for (const marker of [
    'const loadGenerationRef = useRef(0);',
    'const requestId = ++loadGenerationRef.current;',
    'const isCurrent = () => mountedRef.current && loadGenerationRef.current === requestId;',
    'if (!isCurrent()) return;',
    'if (isCurrent()) setLoading(false);',
    'if (!hasLoadedRef.current) setLoading(true);',
    'hasLoadedRef.current = true;',
  ]) assert.ok(source.includes(marker), 'missing Agent Marketplace load guard: ' + marker);
});

test('Agent Marketplace invalidates a pending catalog read on unmount', () => {
  assert.match(source, /mountedRef\.current = true;\s*void load\(\);[\s\S]*return \(\) => \{\s*mountedRef\.current = false;\s*loadGenerationRef\.current \+= 1;/);
});

test('Agent Marketplace install callback survives unmount while local action state remains mounted-only', () => {
  assert.ok(source.includes('if (!mountedRef.current) return;'));
  assert.ok(source.includes('onBotInstalled(bot);\n      if (mountedRef.current) setNotice(t(\'marketplace.createdOk\''));'));
  assert.ok(source.includes('if (mountedRef.current) setBusyId(null);'));
  assert.ok(source.includes('if (mountedRef.current) setError(String(redactDisplayValue'));
});

test('Agent Marketplace install/uninstall/publish completions do not mutate detached UI', () => {
  assert.ok(source.includes('if (mountedRef.current) await load();\n      onBotInstalled(bot);'));
  assert.ok(source.includes('await window.openBot.uninstallMarketplace(entry.id);\n      if (mountedRef.current) await load();'));
  assert.ok(source.includes('if (!mountedRef.current) return;\n      setNotice(t(\'marketplace.publishOk\''));'));
});
