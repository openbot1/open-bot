import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMPONENT = path.join(
  REPO,
  'apps',
  'desktop',
  'src',
  'renderer',
  'components',
  'EventStreamView.tsx',
);

test('EventStreamView ignores stale run-list and event-stream requests', () => {
  const source = fs.readFileSync(COMPONENT, 'utf8');

  assert.match(source, /import \{[^}]*useRef[^}]*\} from 'react'/, 'request generations use stable refs');
  assert.match(source, /import \{[^}]*useLayoutEffect[^}]*\} from 'react'/, 'layout effects close the post-commit stale-response window');
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \{\\s*return \(\) => \{\\s*streamRequestId\.current \+= 1;[\\s\\S]*?\}, \[selectedRunIds, typeFilter, text, t\]\)/,
    'filter changes invalidate the previous stream generation during layout cleanup',
  );
  assert.match(source, /const runsRequestId = useRef\(0\)/, 'run-list refreshes have a generation counter');
  assert.match(source, /runsRequestId\.current !== requestId/, 'stale run-list responses cannot replace current runs');
  assert.match(source, /const streamRequestId = useRef\(0\)/, 'event-stream loads have a generation counter');
  assert.match(source, /const isCurrent = \(\) => mountedRef\.current && streamRequestId\.current === requestId/, 'only the current mounted stream request may update state');
  assert.match(source, /if \(!isCurrent\(\)\) return;[\s\S]*?if \(!result\)/, 'stale stream responses are discarded before result handling');
  assert.match(source, /if \(isCurrent\(\)\) setError\(/, 'stale failures cannot overwrite the current error');
  assert.match(source, /if \(isCurrent\(\)\) setLoading\(false\)/, 'stale completion cannot clear current loading state');
  assert.match(source, /mountedRef\.current = false;[\s\S]*?runsRequestId\.current \+= 1;[\s\S]*?streamRequestId\.current \+= 1;/, 'unmount invalidates both pending request classes');
});
