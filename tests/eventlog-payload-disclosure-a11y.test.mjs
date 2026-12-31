import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/EventLogView.tsx', import.meta.url),
  'utf8',
);

test('Event Log payload disclosure controls identify their persistent regions', () => {
  assert.ok(source.includes("import { useCallback, useEffect, useId, useRef, useState } from 'react';"));
  assert.ok(source.includes('const payloadDisclosureBaseId = useId();'));
  assert.ok(source.includes('{entries.map((entry, index) => {'));
  assert.ok(source.includes('const payloadId = `${payloadDisclosureBaseId}-payload-${index}`;'));
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={payloadId}'));
  assert.ok(source.includes('<div'));
  assert.ok(source.includes('id={payloadId}'));
  assert.ok(source.includes('hidden={!isOpen}'));
  assert.ok(source.includes("style={{ display: isOpen ? 'block' : 'none' }}"));
});

test('Event Log keeps sanitized payload rendering lazy inside the controlled region', () => {
  const regionStart = source.indexOf('id={payloadId}');
  const regionEnd = source.indexOf('</div>', regionStart);
  assert.ok(regionStart >= 0, 'payload region must exist when collapsed');
  assert.ok(regionEnd > regionStart, 'payload region must have a closing element');
  const region = source.slice(regionStart, regionEnd);
  assert.ok(region.includes('{isOpen ? ('));
  assert.ok(region.includes('<pre'));
  assert.ok(region.includes('JSON.stringify(redactToolEventValue(entry.payload), null, 2)'));
  assert.ok(!region.includes('JSON.stringify(entry.payload, null, 2)'));
});
