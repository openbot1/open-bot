import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('agent marketplace preview exposes a named modal dialog', () => {
  assert.match(source, /import \{ useEffect, useId, useLayoutEffect, useRef, useState \} from 'react'/);
  assert.match(source, /const previewTitleId = useId\(\)/);
  assert.match(source, /role="dialog"\s+aria-modal="true"\s+aria-labelledby=\{previewTitleId\}/);
  assert.match(source, /<h2 id=\{previewTitleId\}>/);
  assert.match(source, /aria-describedby=\{previewDescriptionId\}/);
  assert.match(source, /<p id=\{previewDescriptionId\}>/);
  assert.match(source, /data-testid="marketplace-view-back"/);
});

test('both marketplace preview triggers retain their opener for focus restoration', () => {
  assert.equal((source.match(/previewOpenerRef\.current = event\.currentTarget/g) ?? []).length, 2);
  assert.match(source, /const canRestoreFocus = \(element: HTMLElement \| null\)/);
  assert.match(source, /if \(canRestoreFocus\(opener\)\)/);
  assert.match(source, /element\.isConnected/);
  assert.match(source, /getComputedStyle\(element\)\.visibility === 'visible'/);
  assert.match(source, /marketplace-view-back/);
});

test('marketplace preview moves focus inside, contains Tab navigation and closes on Escape', () => {
  assert.match(source, /previewCloseRef\.current\?\.focus\(\)/);
  assert.match(source, /if \(e\.defaultPrevented\) return/);
  assert.match(source, /e\.stopPropagation\(\)/);
  assert.doesNotMatch(source, /stopImmediatePropagation/);
  assert.match(source, /useLayoutEffect\(\(\) => \{/);
  assert.match(source, /window\.addEventListener\('keydown', onKey\);/);
  assert.match(source, /removeEventListener\('keydown', onKey\)/);
  assert.doesNotMatch(source, /addEventListener\('keydown', onKey, true\)/);
  assert.match(source, /element\.tabIndex >= 0/);
  assert.match(source, /getComputedStyle\(element\)\.visibility === 'visible'/);
  assert.ok(source.includes('const selector = ['), 'focus trap builds a generalized focusable selector');
  assert.ok(source.includes("'button:not([disabled])'"), 'enabled buttons are focusable');
  assert.ok(source.includes('Array.from(dialog.querySelectorAll<HTMLElement>(selector))'), 'focusables are collected as HTMLElements');
  assert.ok(source.includes('const activeIndex = focusable.indexOf(document.activeElement as HTMLElement)'), 'current focus position is identified');
  assert.ok(source.includes('const previousIndex = activeIndex <= 0 ? focusable.length - 1 : activeIndex - 1'), 'Shift+Tab moves backward and wraps');
  assert.ok(source.includes('const nextIndex =\n          activeIndex < 0 || activeIndex >= focusable.length - 1 ? 0 : activeIndex + 1'), 'Tab moves forward and wraps');
  assert.match(source, /if \(e\.key === 'Escape'\)[\s\S]*?setPreview\(null\)/);
});
