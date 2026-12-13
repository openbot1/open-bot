import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/MemoryTimelineView.tsx', import.meta.url),
  'utf8',
);

test('Memory Timeline expansion links each event button to its detail region', () => {
  assert.match(source, /id={\`memory-timeline-event-\$\{encodeURIComponent\(event\.id\)\}\`}/);
  assert.match(source, /aria-expanded=\{event\.id === selectedId\}/);
  assert.match(source, /aria-controls=\{[\s\S]*?event\.id === selectedId[\s\S]*?memory-timeline-detail-\$\{encodeURIComponent\(event\.id\)\}/);
  assert.match(source, /id=\{\`memory-timeline-detail-\$\{encodeURIComponent\(event\.id\)\}\`}/);
  assert.match(source, /role="region"/);
  assert.match(source, /aria-labelledby=\{\`memory-timeline-event-\$\{encodeURIComponent\(event\.id\)\}\`}/);
});

test('Memory Timeline detail content and restore action remain selected-event scoped', () => {
  assert.match(source, /selected\?\.id === event\.id && \(/);
  assert.match(source, /selected\.kind === 'block-version'/);
  assert.match(source, /onClick=\{\(\) => void restoreVersion\(selected\)\}/);
  assert.match(source, /data-testid="memory-timeline-restore"/);
});
