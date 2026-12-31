import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/CommandPalette.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/styles.css', import.meta.url),
  'utf8',
);

test('Command Palette keeps its polite empty-result status mounted outside the listbox', () => {
  assert.ok(source.includes("import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'"));
  assert.ok(source.includes("const emptyStatusId = `${useId()}-empty-status`;"));
  assert.ok(source.includes('aria-describedby={items.length === 0 ? emptyStatusId : undefined}'));

  const statusStart = source.indexOf('<div\n          id={emptyStatusId}');
  const statusEnd = source.indexOf('</div>', statusStart);
  const listboxStart = source.indexOf('<div id="command-palette-options"', statusStart);
  assert.ok(statusStart >= 0 && statusEnd > statusStart && listboxStart > statusEnd,
    'the persistent status node renders before and outside the listbox');

  const statusRegion = source.slice(statusStart, listboxStart);
  assert.ok(statusRegion.includes('id={emptyStatusId}'));
  assert.ok(statusRegion.includes('role="status"'));
  assert.ok(statusRegion.includes('aria-live="polite"'));
  assert.ok(statusRegion.includes('aria-atomic="true"'));
  assert.ok(statusRegion.includes("items.length === 0 ? t('palette.empty') : ''"),
    'the same region announces only the localized empty message for zero results');
  assert.ok(statusRegion.includes("' palette-empty-silent'"),
    'the region is visually clipped, not unmounted, while results exist');
  assert.ok(!source.includes('{items.length === 0 && ('),
    'the live region is not conditionally mounted');
  assert.ok(styles.includes('.palette-empty-silent {'));
  assert.ok(styles.includes('clip: rect(0, 0, 0, 0)'));
  assert.ok(styles.includes('clip-path: inset(50%)'));
});

test('Command Palette listbox retains only grouped option results', () => {
  const listboxStart = source.indexOf('<div id="command-palette-options"');
  const listboxEnd = source.indexOf('</div>\n        <footer className="command-palette-footer">', listboxStart);
  assert.ok(listboxStart >= 0 && listboxEnd > listboxStart, 'results listbox remains mounted');
  const listbox = source.slice(listboxStart, listboxEnd);
  assert.ok(listbox.includes('role="listbox"'));
  assert.ok(listbox.includes('role="group"'));
  assert.ok(listbox.includes('role="option"'));
  assert.ok(!listbox.includes('role="status"'), 'status content is not nested inside the listbox');
  assert.ok(source.includes('aria-activedescendant={items.length > 0 ?'));
});
