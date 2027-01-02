import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/McpAppsView.tsx', import.meta.url),
  'utf8',
);

test('MCP Apps v11 panel toggle exposes its accessible controlled region', () => {
  assert.ok(source.includes("import { useCallback, useEffect, useId, useRef, useState } from 'react'"));
  assert.ok(source.includes('const v11PanelRegionId = useId();'));
  assert.ok(source.includes('aria-expanded={showV11Panel}'));
  assert.ok(source.includes('aria-controls={v11PanelRegionId}'));
  assert.ok(source.includes('<div id={v11PanelRegionId} hidden={!showV11Panel}'));
  assert.ok(source.includes("style={{ display: showV11Panel ? 'block' : 'none' }}"));
});

test('MCP Apps v11 panel stays lazily mounted and keeps the existing toggle state', () => {
  assert.ok(source.includes('const [showV11Panel, setShowV11Panel] = useState(false);'));
  assert.ok(source.includes('onClick={() => setShowV11Panel((v) => !v)}'));
  assert.ok(source.includes('{showV11Panel ? <McpAppsPanelV11 /> : null}'));
  assert.ok(!source.includes('{showV11Panel && <McpAppsPanelV11 />}'));
});
