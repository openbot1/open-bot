import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/EventLogViewer.tsx', import.meta.url),
  'utf8',
);

test('Event Log time-travel payload disclosure exposes its state and persistent controlled region', () => {
  assert.ok(source.includes("import { useEffect, useId, useMemo, useRef, useState } from 'react'"));
  assert.ok(source.includes('const payloadDisclosureBaseId = useId();'));
  assert.ok(source.includes('const payloadId = `${payloadDisclosureBaseId}-payload-${i}`;'));
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-label={`${isOpen ? t(\'eventLogTravel.hidePayload\') : t(\'eventLogTravel.showPayload\')}: ${String(redactToolEventValue(timeTravelStepLabel(entry)))}`}'));
  assert.ok(source.includes('aria-controls={payloadId}'));
  assert.ok(source.includes('id={payloadId}'));
  assert.ok(source.includes('hidden={!isOpen}'));
  assert.ok(source.includes("style={{ display: isOpen ? 'block' : 'none' }}"));
  assert.ok(!source.includes('{isOpen && ('));
});

test('Event Log time-travel keeps payload rendering lazy and redacted', () => {
  const start = source.indexOf('id={payloadId}');
  const end = source.indexOf('</div>', start);
  assert.ok(start >= 0 && end > start, 'payload controlled region must stay mounted');
  const region = source.slice(start, end);
  assert.ok(region.includes('{isOpen ? ('));
  assert.ok(region.includes('JSON.stringify(redactToolEventValue(entry.payload), null, 2)'));
  assert.ok(!region.includes('JSON.stringify(entry.payload, null, 2)'));
  assert.ok(source.includes('const key = `${entry.at}|${entry.kind}|${i}`;'));
  assert.ok(source.includes('const toggleExpanded = (key: string): void => {'));
  assert.ok(source.includes('expanded.has(key)'));
});
