import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/Sidebar.tsx', import.meta.url),
  'utf8',
);

test('expanded sidebar resets the mobile navigation scroll after React commits visibility', () => {
  assert.ok(source.includes("useEffect, useId, useLayoutEffect, useRef, useState"));
  assert.ok(source.includes('useLayoutEffect(() => {'));
  assert.ok(source.includes("if (collapsed) return;"));
  assert.ok(source.includes("document.getElementById('workspace-sidebar-scroll')"));
  assert.ok(source.includes('if (scrollRegion) scrollRegion.scrollTop = 0;'));
  assert.ok(source.includes('}, [collapsed]);'));
  assert.ok(!source.includes('requestAnimationFrame(() => {'));
  assert.ok(source.includes('onClick={onToggleCollapse}'));
});
