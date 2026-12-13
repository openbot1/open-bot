import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sidebar = fs.readFileSync(
  path.join(repo, 'apps/desktop/src/renderer/components/Sidebar.tsx'),
  'utf8',
);

test('Sidebar announces bot running/idle transitions without announcing initial state', () => {
  assert.match(sidebar, /const \[runningAnnouncement, setRunningAnnouncement\] = useState\(''\)/);
  assert.match(sidebar, /useRef<ReadonlySet<string>>\(runningBotIds\)/);
  assert.match(sidebar, /const previous = previousRunningIdsRef\.current/);
  assert.match(sidebar, /const next = new Set\(runningBotIds\)/);
  assert.match(sidebar, /const wasRunning = previous\.has\(bot\.id\)/);
  assert.match(sidebar, /const isRunning = next\.has\(bot\.id\)/);
  assert.match(sidebar, /if \(wasRunning === isRunning\) return \[\]/);
  assert.match(sidebar, /previousRunningIdsRef\.current = next/);
  assert.match(sidebar, /setRunningAnnouncement\(announcements\.join\('\. '\)\)/);
  assert.match(sidebar, /\[bots, runningBotIds, t\]/);
  assert.match(sidebar, /role="status"/);
  assert.match(sidebar, /aria-live="polite"/);
  assert.match(sidebar, /aria-atomic="true"/);
  assert.match(sidebar, /data-testid="bot-running-announcement"/);
  assert.match(sidebar, /\{runningAnnouncement\}/);
  assert.match(sidebar, /t\('sidebar\.botRunning'\)/);
  assert.match(sidebar, /t\('sidebar\.botIdle'\)/);
});

test('Sidebar keeps the existing visual bot activity indicator wired to live state', () => {
  assert.match(sidebar, /className=\{\`bot-status \$\{runningBotIds\.has\(bot\.id\) \? 'running' : 'idle'\}\`\}/);
  assert.match(sidebar, /runningBotIds\.has\(bot\.id\) \? t\('sidebar\.botRunning'\) : t\('sidebar\.botIdle'\)/);
});
