import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/RunReplayView.tsx', import.meta.url),
  'utf8',
);

test('Run Replay event payload disclosures keep their aria-controls targets mounted while collapsed', () => {
  assert.ok(source.includes("import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'"));
  assert.ok(source.includes('const payloadRegionBaseId = useId();'));
  assert.ok(source.includes('const payloadId = `${payloadRegionBaseId}-event-${event.seq}`;'));
  assert.ok(source.includes('aria-expanded={isOpen}'));
  assert.ok(source.includes('aria-controls={payloadId}'));
  assert.ok(source.includes('id={payloadId}'));
  assert.ok(source.includes('hidden={!isOpen}'));
  assert.ok(source.includes("style={{ display: isOpen ? 'block' : 'none' }}"));
  assert.ok(!source.includes('{isOpen && ('));
});

test('Run Replay serializes safe event payloads only while expanded and keeps event-specific labels', () => {
  const start = source.indexOf('id={payloadId}');
  const end = source.indexOf('</div>', start);
  assert.ok(start >= 0 && end > start, 'controlled payload region exists when collapsed');
  const region = source.slice(start, end);
  assert.ok(region.includes('{isOpen ? ('));
  assert.ok(region.includes('JSON.stringify(safeDisplayPayload(event.payload), null, 2)'));
  assert.ok(!region.includes('JSON.stringify(event.payload, null, 2)'));
  assert.ok(source.includes('aria-label={`${isOpen ? t(\'runlog.hidePayload\') : t(\'runlog.showPayload\')} — ${event.type} #${event.seq}`}'));
  assert.ok(source.includes('const key = `${event.runId}:${event.seq}`;'));
  assert.ok(source.includes('const toggleExpanded = (key: string): void => {'));
});
