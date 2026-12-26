import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = readFileSync(
  path.join(REPO, 'apps/desktop/src/renderer/components/RunReplayView.tsx'),
  'utf8',
);

test('Run Replay announces first-page loading and empty results', () => {
  assert.match(
    VIEW,
    /className="run-replay-loading" role="status" aria-live="polite" aria-atomic="true"/,
  );
  assert.match(
    VIEW,
    /className="empty run-replay-empty" role="status" aria-live="polite" aria-atomic="true"/,
  );
});

test('Run Replay announces settled event counts and connects pagination to the event list', () => {
  assert.match(
    VIEW,
    /className="run-replay-event-count" role="status" aria-live="polite" aria-atomic="true"/,
  );
  assert.match(VIEW, /<ol className="run-replay-event-list" id="run-replay-event-list">/);
  assert.match(VIEW, /aria-controls="run-replay-event-list"/);
  assert.match(VIEW, /aria-busy=\{loading \|\| loadingMore\}/);
  assert.match(VIEW, /className="run-replay-load-more">[\s\S]*?<button[\s\S]*?aria-controls="run-replay-event-list"[\s\S]*?disabled=\{loadingMore\}/);
});

test('Incremental loading is announced outside the busy timeline subtree', () => {
  const timelineStart = VIEW.indexOf('<section className="run-replay-timeline"');
  const loadingMoreStatus = VIEW.indexOf('className="run-replay-loading run-replay-loading-more"');
  assert.ok(timelineStart >= 0, 'timeline busy region exists');
  assert.ok(loadingMoreStatus > timelineStart, 'loading-more status follows the timeline');
  assert.match(
    VIEW,
    /<\/section>\s*\{loadingMore && \(\s*<p className="run-replay-loading run-replay-loading-more" role="status" aria-live="polite" aria-atomic="true">/,
  );
  assert.doesNotMatch(
    VIEW.slice(timelineStart, loadingMoreStatus),
    /run-replay-loading-more/,
    'the status message must not be hidden inside the aria-busy subtree',
  );
});
