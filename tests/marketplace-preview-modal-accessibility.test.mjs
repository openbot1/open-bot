import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/AgentMarketplaceView.tsx', import.meta.url),
  'utf8',
);

test('agent marketplace preview exposes a named modal dialog', () => {
  assert.match(source, /import \{ useEffect, useId, useRef, useState \} from 'react'/);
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
  assert.ok(source.includes('previewCloseRef.current?.focus()'));
  assert.ok(source.includes('if (e.defaultPrevented) return'));
  assert.ok(source.includes('e.stopImmediatePropagation()'));
  assert.ok(source.includes('element.tabIndex >= 0'));
  assert.ok(source.includes("getComputedStyle(element).visibility === 'visible'"));
  assert.ok(source.includes('const selector = ['), 'focus trap builds a generalized focusable selector');
  assert.ok(source.includes("'button:not([disabled])'"), 'enabled buttons are focusable');
  assert.ok(source.includes('Array.from(dialog.querySelectorAll<HTMLElement>(selector))'), 'focusables are collected as HTMLElements');
  assert.ok(source.includes('active === dialog'), 'dialog itself is handled as an out-of-range focus position');
  assert.ok(source.includes('e.shiftKey && (active === first || active === dialog || !dialog.contains(active))'), 'Shift+Tab wraps only from the first/outside position');
  assert.ok(source.includes('!e.shiftKey && (active === last || active === dialog || !dialog.contains(active))'), 'Tab wraps only from the last/outside position');
  assert.ok(source.includes("if (e.key === 'Escape')") && source.includes('setPreview(null)'), 'Escape closes the preview');
  assert.ok(source.includes("removeEventListener('keydown', onKey, true)"), 'keyboard listener is cleaned up');
});
