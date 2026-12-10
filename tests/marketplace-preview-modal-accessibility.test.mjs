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
  assert.match(source, /previewCloseRef\.current\?\.focus\(\)/);
  assert.match(source, /if \(e\.defaultPrevented\) return/);
  assert.match(source, /e\.stopImmediatePropagation\(\)/);
  assert.match(source, /element\.tabIndex >= 0/);
  assert.match(source, /getComputedStyle\(element\)\.visibility === 'visible'/);
  assert.match(source, /active === dialog/);
  assert.match(source, /querySelectorAll<HTMLButtonElement>\('button:not\(\[disabled\]\)'\)/);
  assert.match(source, /e\.shiftKey && \(active === first \|\| !dialog\.contains\(active\)\)/);
  assert.match(source, /!e\.shiftKey && \(active === last \|\| !dialog\.contains\(active\)\)/);
  assert.match(source, /if \(e\.key === 'Escape'\)[\s\S]*?setPreview\(null\)/);
  assert.match(source, /removeEventListener\('keydown', onKey, true\)/);
});
