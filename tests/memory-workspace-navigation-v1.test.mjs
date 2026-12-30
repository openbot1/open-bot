import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../apps/desktop/src/renderer/components/MemoryView.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../apps/desktop/src/renderer/components/MemoryView.css', import.meta.url), 'utf8');
const packagedVerifier = readFileSync(new URL('../scripts/ci/verify-packaged-electron.mjs', import.meta.url), 'utf8');

test('Memory workspace exposes a keyboard-operable tablist and labelled panel', () => {
  assert.match(source, /role="tablist"/);
  assert.match(source, /aria-orientation="horizontal"/);
  assert.match(source, /role="tab"/);
  assert.match(source, /aria-selected=\{tab ===/);
  assert.match(source, /aria-controls="memory-tab-panel"/);
  assert.match(source, /tabIndex=\{tab ===/);
  assert.match(source, /case 'ArrowRight'/);
  assert.match(source, /case 'ArrowLeft'/);
  assert.match(source, /case 'Home'/);
  assert.match(source, /case 'End'/);
  assert.match(source, /role="tabpanel"/);
  assert.match(source, /aria-labelledby=\{\x60memory-tab-\$\{tab\}\x60\}/);
});

test('Memory workspace visual system stays responsive and accessible', () => {
  assert.match(css, /overflow-x:\s*auto/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /@media \(max-width: 480px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.match(css, /var\(--surface-muted\)/);
  assert.match(css, /var\(--surface-hover\)/);
  assert.match(css, /var\(--surface-active\)/);
  assert.doesNotMatch(css, /var\(--surface\)/, 'undefined --surface token must not return');
  assert.match(css, /var\(--text-dim\)/);
});

test('Memory workspace protects newer bot/search snapshots from stale loads', () => {
  assert.match(source, /const loadSequence = useRef\(0\)/);
  assert.match(source, /const requestId = \+\+loadSequence\.current/);
  assert.match(source, /if \(requestId !== loadSequence\.current\) return/);
  assert.match(source, /if \(requestId === loadSequence\.current\) setLoading\(false\)/);
  assert.match(source, /loadSequence\.current \+= 1/);
});

test('packaged Electron smoke mounts the real Memory route and verifies all 14 tab destinations', () => {
  assert.match(packagedVerifier, /\[data-nav-key="memory"\]/);
  assert.match(packagedVerifier, /document\.querySelector\('\.memory-workspace'\)/);
  assert.match(packagedVerifier, /memorySurface\.tabCount, 14/);
  assert.match(packagedVerifier, /memorySurface\.selectedCount, 1/);
  assert.match(packagedVerifier, /memorySurface\.panelLabelledBy, memorySurface\.selectedId/);
});

test('packaged Electron smoke verifies the real Memory route at a 390px mobile viewport', () => {
  assert.match(packagedVerifier, /Emulation\.setDeviceMetricsOverride/);
  assert.match(packagedVerifier, /sidebar-collapse-toggle/);
  assert.match(packagedVerifier, /sidebarCollapsed, true/);
  assert.match(packagedVerifier, /width: 390/);
  assert.match(packagedVerifier, /documentWidth <= 391/);
  assert.match(packagedVerifier, /tabOverflowX, 'auto'/);
  assert.match(packagedVerifier, /groupCount, 4/);
  assert.match(packagedVerifier, /activeGroupCount, 1/);
  assert.match(packagedVerifier, /selectMemoryGroup/);
  assert.match(packagedVerifier, /assertMemoryTabMove\('End', 'memory-tab-v11-panel'/);
  assert.match(packagedVerifier, /firstTabId/);
  assert.match(packagedVerifier, /state\.focusedId, group\.tabIds\[0\]/);
  assert.match(packagedVerifier, /Input\.dispatchKeyEvent/);
  assert.match(packagedVerifier, /keyDown/);
  assert.match(packagedVerifier, /keyUp/);
  assert.match(packagedVerifier, /memoryKeyCodes = \{ ArrowRight: 39, ArrowLeft: 37, Home: 36, End: 35 \}/);
  assert.match(packagedVerifier, /assertMemoryTabMove\('ArrowRight', 'memory-tab-blocks'/);
  assert.match(packagedVerifier, /assertMemoryTabMove\('ArrowLeft', 'memory-tab-memories'/);
  assert.match(packagedVerifier, /assertMemoryTabMove\('End', 'memory-tab-blocks-editor'/);
  assert.match(packagedVerifier, /Core ArrowRight wrap-around/);
  assert.match(packagedVerifier, /Core ArrowLeft wrap-around/);
  assert.match(packagedVerifier, /assertMemoryTabMove\('Home', 'memory-tab-memories'/);
  assert.match(packagedVerifier, /state\.selectedIds, \[expectedId\]/);
  assert.match(packagedVerifier, /group\.tabIds/);
  assert.match(packagedVerifier, /Emulation\.clearDeviceMetricsOverride/);
});


test('packaged Electron smoke terminates the Windows process tree and retries transient profile cleanup locks', () => {
  assert.match(packagedVerifier, /execFileSync\('taskkill', \['\/PID', String\(proc\.pid\), '\/T', '\/F'\]/);
  assert.match(packagedVerifier, /maxRetries:\s*20/);
  assert.match(packagedVerifier, /retryDelay:\s*250/);
});

test('Memory workspace is a labelled main landmark', () => {
  assert.match(source, /<main className="main memory-workspace" aria-labelledby="memory-workspace-heading">/);
  assert.match(source, /<h2 id="memory-workspace-heading">\{t\('memory\.title'\)\}<\/h2>/);
});
