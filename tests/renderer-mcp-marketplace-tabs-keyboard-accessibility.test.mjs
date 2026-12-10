import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('MCP Marketplace tabs use one roving tab stop and a linked panel', () => {
  assert.match(source, /role="tablist" aria-label=\{t\('mcp\.title'\)\}/);
  assert.match(source, /tabIndex=\{tab === name \? 0 : -1\}/);
  assert.match(source, /aria-controls="mcp-marketplace-tabpanel"/);
  assert.match(source, /role="tabpanel"/);
  const tick = String.fromCharCode(96);
  assert.ok(source.includes('id={' + tick + 'mcp-marketplace-tab-' + '$' + '{name}' + tick + '}'));
  assert.ok(source.includes('aria-labelledby={' + tick + 'mcp-marketplace-tab-' + '$' + '{tab}' + tick + '}'));
});

test('MCP Marketplace tabs support ArrowLeft/ArrowRight wrap and Home/End', () => {
  assert.match(source, /case 'ArrowRight':[\s\S]*?nextIndex = \(currentIndex \+ 1\) % MARKETPLACE_TABS\.length/);
  assert.match(source, /case 'ArrowLeft':[\s\S]*?nextIndex = \(currentIndex - 1 \+ MARKETPLACE_TABS\.length\) % MARKETPLACE_TABS\.length/);
  assert.match(source, /case 'Home':[\s\S]*?nextIndex = 0/);
  assert.match(source, /case 'End':[\s\S]*?nextIndex = MARKETPLACE_TABS\.length - 1/);
  assert.match(source, /tabButtons\?\.\[nextIndex\]\?\.focus\(\)/);
  assert.match(source, /setTab\(MARKETPLACE_TABS\[nextIndex\]\)/);
});
