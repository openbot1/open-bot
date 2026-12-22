import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const helperPath = join(repo, 'apps/desktop/src/renderer/components/engineCustomCliRemovalState.ts');

function findCompiled(dir, name) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findCompiled(full, name);
      if (found) return found;
    } else if (entry.name === name) {
      return full;
    }
  }
  throw new Error('compiled helper not found under ' + dir);
}

function loadHelper() {
  const outDir = mkdtempSync(join(tmpdir(), 'engine-custom-cli-removal-'));
  execFileSync(process.execPath, [
    join(repo, 'node_modules/typescript/bin/tsc'),
    '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck',
    '--outDir', outDir, helperPath,
  ], { stdio: 'pipe' });
  return createRequire(import.meta.url)(findCompiled(outDir, 'engineCustomCliRemovalState.js'));
}

const { reserveCustomCliRemoval, releaseCustomCliRemoval } = loadHelper();

test('custom CLI removal is single-flight for the same engine kind', () => {
  const pending = new Set();
  assert.equal(reserveCustomCliRemoval(pending, 'custom-acp:agent-a'), true);
  assert.equal(reserveCustomCliRemoval(pending, 'custom-acp:agent-a'), false);
  assert.deepEqual([...pending], ['custom-acp:agent-a']);
});

test('removing different custom CLIs uses independent locks', () => {
  const pending = new Set();
  assert.equal(reserveCustomCliRemoval(pending, 'custom-acp:agent-a'), true);
  assert.equal(reserveCustomCliRemoval(pending, 'custom-acp:agent-b'), true);
  assert.equal(reserveCustomCliRemoval(pending, 'custom-acp:agent-a'), false);
  assert.deepEqual([...pending].sort(), ['custom-acp:agent-a', 'custom-acp:agent-b']);
});

test('releasing one custom CLI removal does not clear another active removal', () => {
  const pending = new Set(['custom-acp:agent-a', 'custom-acp:agent-b']);
  releaseCustomCliRemoval(pending, 'custom-acp:agent-a');
  assert.deepEqual([...pending], ['custom-acp:agent-b']);
  assert.equal(reserveCustomCliRemoval(pending, 'custom-acp:agent-a'), true);
  releaseCustomCliRemoval(pending, 'custom-acp:agent-a');
  releaseCustomCliRemoval(pending, 'custom-acp:agent-b');
  assert.equal(pending.size, 0);
});

test('Settings reserves the synchronous removal lock before IPC and always releases in finally', () => {
  const settings = readFileSync(join(repo, 'apps/desktop/src/renderer/components/SettingsView.tsx'), 'utf8');
  const start = settings.indexOf('const doRemoveCustomCli = async');
  const end = settings.indexOf('\n  };', start) + '\n  };'.length;
  assert.ok(start >= 0 && end > start, 'doRemoveCustomCli handler must exist');
  const handler = settings.slice(start, end);
  assert.ok(handler.indexOf('reserveCustomCliRemoval(') < handler.indexOf("callOpenBot<DetectedEnginesView>("), 'lock must be reserved before invoking the asynchronous remove IPC');
  assert.ok(handler.includes('releaseCustomCliRemoval(pendingCustomCliRemovalKindsRef.current, kind)'), 'the lock must be released in finally');
  assert.ok(handler.includes('finally {'), 'cleanup must run for success and failure');
});

test('Settings surfaces pending removals and serializes conflicting engine operations', () => {
  const settings = readFileSync(join(repo, 'apps/desktop/src/renderer/components/SettingsView.tsx'), 'utf8');
  const tab = readFileSync(join(repo, 'apps/desktop/src/renderer/components/SettingsBotModelTab.tsx'), 'utf8');
  const card = readFileSync(join(repo, 'apps/desktop/src/renderer/components/EngineStatusView.tsx'), 'utf8');
  const shared = readFileSync(join(repo, 'apps/desktop/src/renderer/components/settings/settingsShared.ts'), 'utf8');
  const fixture = readFileSync(join(repo, 'tests/fixtures/settings-loading-v068c-harness.tsx'), 'utf8');
  assert.match(settings, /pendingCustomCliRemovalKindsRef = useRef\(new Set<string>\(\)\)/);
  assert.match(settings, /pendingCustomCliRemovalKinds, setPendingCustomCliRemovalKinds/);
  assert.match(settings, /pendingCustomCliRemovalKindsRef\.current\.has\(kind\)/);
  assert.match(settings, /pendingCustomCliRemovalKindsRef\.current\.size > 0/);
  assert.match(settings, /pendingCustomCliRemovalKinds,/);
  assert.match(tab, /pendingCustomCliRemovalKinds/);
  assert.match(tab, /pendingCustomCliRemovalKinds=\{pendingCustomCliRemovalKinds\}/);
  assert.match(card, /pendingCustomCliRemovalKinds\.has\(engine\.kind\)/);
  assert.match(card, /customCliSaving/);
  assert.match(shared, /pendingCustomCliRemovalKinds: ReadonlySet<string>/);
  assert.match(fixture, /pendingCustomCliRemovalKinds: new Set<string>\(\)/);
});
