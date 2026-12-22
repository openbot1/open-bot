import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixturePath = join(repo, 'tests/fixtures/settings-loading-v068c-harness.tsx');
const helperPath = join(repo, 'apps/desktop/src/renderer/components/engineToggleState.ts');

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
  const outDir = mkdtempSync(join(tmpdir(), 'engine-toggle-race-'));
  execFileSync(process.execPath, [
    join(repo, 'node_modules/typescript/bin/tsc'),
    '--module', 'commonjs', '--target', 'es2022', '--skipLibCheck',
    '--outDir', outDir, helperPath,
  ], { stdio: 'pipe' });
  return createRequire(import.meta.url)(findCompiled(outDir, 'engineToggleState.js'));
}

const {
  mergeEngineToggleResult,
  mergeEngineSnapshotPreservingPending,
  mergeEngineRedetectResult,
  rollbackEngineToggle,
  reserveEngineToggle,
  releaseEngineToggle,
} = loadHelper();

function view(aEnabled, bEnabled, detectedAt = 'snapshot') {
  return {
    detectedAt,
    engines: {
      engineA: { kind: 'engineA', enabled: aEnabled, status: 'available', detectedAt },
      engineB: { kind: 'engineB', enabled: bEnabled, status: 'available', detectedAt },
    },
  };
}

test('late failure for engine A cannot roll back engine B optimistic or completed state', () => {
  const initial = view(false, false);
  const optimisticA = {
    ...initial,
    engines: { ...initial.engines, engineA: { ...initial.engines.engineA, enabled: true } },
  };
  const optimisticAB = {
    ...optimisticA,
    engines: { ...optimisticA.engines, engineB: { ...optimisticA.engines.engineB, enabled: true } },
  };

  const afterAFailure = rollbackEngineToggle(optimisticAB, 'engineA', false);
  assert.equal(afterAFailure.engines.engineA.enabled, false);
  assert.equal(afterAFailure.engines.engineB.enabled, true);

  const afterBSuccess = mergeEngineToggleResult(
    afterAFailure,
    view(false, true, 'B completed'),
    'engineB',
  );
  assert.equal(afterBSuccess.engines.engineA.enabled, false);
  assert.equal(afterBSuccess.engines.engineB.enabled, true);
});

test('out-of-order full snapshots update only their own engine', () => {
  const initial = view(false, false);
  const optimistic = {
    ...initial,
    engines: {
      ...initial.engines,
      engineA: { ...initial.engines.engineA, enabled: true },
      engineB: { ...initial.engines.engineB, enabled: true },
    },
  };

  const afterASuccess = mergeEngineToggleResult(optimistic, view(true, false, 'A completed'), 'engineA');
  assert.equal(afterASuccess.engines.engineA.enabled, true);
  assert.equal(afterASuccess.engines.engineB.enabled, true);

  const afterBFailure = rollbackEngineToggle(afterASuccess, 'engineB', false);
  assert.equal(afterBFailure.engines.engineA.enabled, true);
  assert.equal(afterBFailure.engines.engineB.enabled, false);
});

test('fresh full snapshots preserve pending toggle values and do not resurrect removed engines', () => {
  const current = {
    ...view(false, true, 'before refresh'),
    engines: {
      engineA: { ...view(false, false, 'before refresh').engines.engineA, enabled: true, version: 'optimistic' },
      engineB: { ...view(false, true, 'before refresh').engines.engineB, enabled: true },
    },
  };
  const refreshed = {
    ...view(false, false, 'fresh metadata'),
    engines: {
      engineA: { ...view(false, false, 'fresh metadata').engines.engineA, enabled: false, version: 'fresh-version' },
      engineB: { ...view(false, false, 'fresh metadata').engines.engineB, enabled: false },
    },
  };

  const merged = mergeEngineSnapshotPreservingPending(current, refreshed, new Set(['engineA']));
  assert.equal(merged.engines.engineA.enabled, true, 'pending optimistic value must win');
  assert.equal(merged.engines.engineA.version, 'fresh-version', 'fresh metadata must still be applied');
  assert.equal(merged.engines.engineB.enabled, false, 'non-pending engines follow the snapshot');

  const removed = mergeEngineSnapshotPreservingPending(current, {
    ...refreshed,
    engines: { engineB: refreshed.engines.engineB },
  }, new Set(['engineA']));
  assert.equal('engineA' in removed.engines, false, 'removed engine must not be resurrected');
});

test('late toggle response cannot resurrect an engine removed by a newer full snapshot', () => {
  const beforeRemoval = '2026-12-20T10:00:00.000Z';
  const removalTime = '2026-12-20T10:04:00.000Z';
  const current = view(false, true, beforeRemoval);
  const afterRemoval = mergeEngineSnapshotPreservingPending(current, {
    detectedAt: removalTime,
    engines: { engineB: { ...current.engines.engineB, enabled: false, detectedAt: removalTime } },
  }, new Set(['engineA']));

  assert.equal('engineA' in afterRemoval.engines, false, 'new snapshot removes engine A');

  const lateToggleResponse = mergeEngineToggleResult(
    afterRemoval,
    view(true, true, '2026-12-20T10:02:00.000Z'),
    'engineA',
  );
  assert.strictEqual(lateToggleResponse, afterRemoval, 'stale response must be ignored');
  assert.equal('engineA' in lateToggleResponse.engines, false, 'late response must not resurrect removed engine A');
  assert.equal(lateToggleResponse.detectedAt, removalTime);
});

test('late toggle result updates only enabled and preserves newer detector metadata', () => {
  const current = view(true, false, 'fresh redetect');
  current.engines.engineA = {
    ...current.engines.engineA,
    label: 'Fresh engine label',
    binaryPath: '/fresh/engine-a',
    version: '2.0.0',
    detectedAt: 'fresh engine detection',
  };

  const lateToggleSnapshot = view(false, false, 'older toggle snapshot');
  lateToggleSnapshot.engines.engineA = {
    ...lateToggleSnapshot.engines.engineA,
    label: 'Stale engine label',
    binaryPath: '/old/engine-a',
    version: '1.0.0',
    detectedAt: 'older engine detection',
  };

  const merged = mergeEngineToggleResult(current, lateToggleSnapshot, 'engineA');

  assert.equal(merged.engines.engineA.enabled, false, 'toggle response must apply the requested enabled state');
  assert.equal(merged.engines.engineA.label, 'Fresh engine label', 'newer label must survive');
  assert.equal(merged.engines.engineA.binaryPath, '/fresh/engine-a', 'newer binary path must survive');
  assert.equal(merged.engines.engineA.version, '2.0.0', 'newer version must survive');
  assert.equal(merged.engines.engineA.detectedAt, 'fresh engine detection', 'newer per-engine detection time must survive');
  assert.equal(merged.detectedAt, 'fresh redetect', 'newer full-snapshot detection time must survive');
});

function datedView(snapshotAt, engineAAt, engineBAt) {
  const result = view(false, false, snapshotAt);
  result.engines.engineA = { ...result.engines.engineA, detectedAt: engineAAt };
  result.engines.engineB = { ...result.engines.engineB, detectedAt: engineBAt };
  return result;
}

test('a newer inventory event cannot roll back an individual row with a newer observation time', () => {
  const current = datedView(
    '2026-12-20T10:03:00.000Z',
    '2026-12-20T10:03:00.000Z',
    '2026-12-20T10:02:00.000Z',
  );
  current.engines.engineA.label = 'latest A';
  const laterEventForB = datedView(
    '2026-12-20T10:04:00.000Z',
    '2026-12-20T10:01:00.000Z',
    '2026-12-20T10:04:00.000Z',
  );
  laterEventForB.engines.engineA.label = 'stale A carried in B response';
  laterEventForB.engines.engineB.label = 'fresh B';
  const merged = mergeEngineSnapshotPreservingPending(current, laterEventForB, new Set());
  assert.strictEqual(merged.engines.engineA, current.engines.engineA);
  assert.equal(merged.engines.engineA.label, 'latest A');
  assert.equal(merged.engines.engineB.label, 'fresh B');
  assert.equal(merged.detectedAt, '2026-12-20T10:04:00.000Z');
});

test('a stale full-inventory event cannot resurrect an engine removed by a newer inventory', () => {
  const current = {
    detectedAt: '2026-12-20T10:04:00.000Z',
    engines: {
      engineB: {
        ...view(false, true, '2026-12-20T10:04:00.000Z').engines.engineB,
      },
    },
  };
  const staleEvent = view(false, false, '2026-12-20T10:02:00.000Z');
  const merged = mergeEngineSnapshotPreservingPending(current, staleEvent, new Set());
  assert.equal('engineA' in merged.engines, false);
  assert.equal(merged.detectedAt, current.detectedAt);
});

test('out-of-order per-engine redetects merge only their target engine', () => {
  const initial = datedView(
    '2026-12-20T10:00:00.000Z',
    '2026-12-20T10:00:00.000Z',
    '2026-12-20T10:00:00.000Z',
  );
  const redetectB = datedView(
    '2026-12-20T10:02:00.000Z',
    '2026-12-20T10:00:00.000Z',
    '2026-12-20T10:02:00.000Z',
  );
  redetectB.engines.engineA.label = 'stale A in B response';
  redetectB.engines.engineB.label = 'fresh B';
  const redetectA = datedView(
    '2026-12-20T10:01:00.000Z',
    '2026-12-20T10:01:00.000Z',
    '2026-12-20T10:00:00.000Z',
  );
  redetectA.engines.engineA.label = 'fresh A';
  redetectA.engines.engineB.label = 'stale B in A response';

  // B completes first. A's older whole-inventory response must update only A.
  const afterB = mergeEngineRedetectResult(initial, redetectB, 'engineB');
  const afterA = mergeEngineRedetectResult(afterB, redetectA, 'engineA');
  assert.equal(afterA.engines.engineA.label, 'fresh A');
  assert.equal(afterA.engines.engineB.label, 'fresh B');
  assert.equal(afterA.detectedAt, '2026-12-20T10:02:00.000Z');
});

test('late per-engine redetect cannot overwrite newer metadata or resurrect a removed engine', () => {
  const current = datedView(
    '2026-12-20T10:03:00.000Z',
    '2026-12-20T10:03:00.000Z',
    '2026-12-20T10:03:00.000Z',
  );
  current.engines.engineA.label = 'newer A';
  const stale = datedView(
    '2026-12-20T10:01:00.000Z',
    '2026-12-20T10:01:00.000Z',
    '2026-12-20T10:01:00.000Z',
  );
  stale.engines.engineA.label = 'stale A';
  assert.strictEqual(mergeEngineRedetectResult(current, stale, 'engineA'), current);

  const tiedTimestamp = datedView(
    '2026-12-20T10:03:00.000Z',
    '2026-12-20T10:03:00.000Z',
    '2026-12-20T10:03:00.000Z',
  );
  tiedTimestamp.engines.engineA.label = 'ambiguous same-time A';
  assert.strictEqual(
    mergeEngineRedetectResult(current, tiedTimestamp, 'engineA'),
    current,
    'equal timestamps must not let an ambiguous result overwrite current state',
  );

  const afterRemoval = {
    detectedAt: '2026-12-20T10:04:00.000Z',
    engines: { engineB: current.engines.engineB },
  };
  const lateResult = mergeEngineRedetectResult(afterRemoval, stale, 'engineA');
  assert.strictEqual(lateResult, afterRemoval);
  assert.equal('engineA' in lateResult.engines, false);
});

test('a per-engine response missing its target is ignored, not treated as inventory removal', () => {
  const current = datedView(
    '2026-12-20T10:00:00.000Z',
    '2026-12-20T10:00:00.000Z',
    '2026-12-20T10:00:00.000Z',
  );
  const result = {
    detectedAt: '2026-12-20T10:01:00.000Z',
    engines: { engineB: { ...current.engines.engineB, detectedAt: '2026-12-20T10:01:00.000Z' } },
  };
  const merged = mergeEngineRedetectResult(current, result, 'engineA');
  assert.strictEqual(merged, current, 'per-engine result cannot infer that its target was removed');
  assert.equal('engineA' in merged.engines, true);
  assert.equal(merged.engines.engineB, current.engines.engineB);
});

test('per-engine redetect preserves an optimistic toggle while its IPC mutation is pending', () => {
  const current = datedView(
    '2026-12-20T10:00:00.000Z',
    '2026-12-20T10:00:00.000Z',
    '2026-12-20T10:00:00.000Z',
  );
  current.engines.engineA.enabled = true;
  const redetected = datedView(
    '2026-12-20T10:01:00.000Z',
    '2026-12-20T10:01:00.000Z',
    '2026-12-20T10:00:00.000Z',
  );
  redetected.engines.engineA.enabled = false;
  redetected.engines.engineA.label = 'fresh A metadata';

  const merged = mergeEngineRedetectResult(
    current,
    redetected,
    'engineA',
    new Set(['engineA']),
  );
  assert.equal(merged.engines.engineA.enabled, true, 'pending toggle state must remain authoritative');
  assert.equal(merged.engines.engineA.label, 'fresh A metadata', 'fresh detection metadata must still apply');
  assert.equal(merged.engines.engineB.detectedAt, current.engines.engineB.detectedAt);
});

test('same-engine requests are single-flight while different engines may proceed', () => {
  const pending = new Set();
  assert.equal(reserveEngineToggle(pending, 'engineA'), true);
  assert.equal(reserveEngineToggle(pending, 'engineA'), false);
  assert.equal(reserveEngineToggle(pending, 'engineB'), true);
  releaseEngineToggle(pending, 'engineA');
  assert.equal(reserveEngineToggle(pending, 'engineA'), true);
});

test('Settings disables only the engine whose IPC mutation is pending and renderer fixtures model the new shared state', () => {
  const settings = readFileSync(join(repo, 'apps/desktop/src/renderer/components/SettingsView.tsx'), 'utf8');
  const botModelTab = readFileSync(join(repo, 'apps/desktop/src/renderer/components/SettingsBotModelTab.tsx'), 'utf8');
  const card = readFileSync(join(repo, 'apps/desktop/src/renderer/components/EngineStatusView.tsx'), 'utf8');
  const fixture = readFileSync(fixturePath, 'utf8');
  assert.match(settings, /reserveEngineToggle\(pendingEngineToggleKindsRef\.current, kind\)/);
  assert.match(settings, /mergeEngineToggleResult\(cur, res, kind\)/);
  assert.match(settings, /mergeEngineRedetectResult\(cur, res, kind, pendingEngineToggleKindsRef\.current\)/);
  assert.match(settings, /pendingEngineToggleKindsRef\.current\.has\(kind\)/);
  assert.match(settings, /redetectingEngineKindsRef\.current\.has\(kind\)/);
  assert.match(settings, /redetectingRef\.current \|\| redetectingEngineKindsRef\.current\.size > 0/);
  assert.match(settings, /redetectingRef\.current = true/);
  assert.match(settings, /redetectingRef\.current = false/);
  assert.match(settings, /redetectingRef\.current \|\| customSaving \|\| pendingCustomCliRemovalKindsRef\.current\.has\(kind\) \|\| pendingEngineToggleKindsRef\.current\.has\(kind\)/);
  assert.match(botModelTab, /disabled=\{redetecting \|\| redetectingEngineKinds\.size > 0 \|\| pendingCustomCliRemovalKinds\.size > 0 \|\| customSaving\}/);
  assert.match(botModelTab, /fullRedetecting=\{redetecting\}/);
  assert.match(card, /const isBusy = fullRedetecting \|\| isRedetecting \|\| pendingEngineKinds\.has\(engine\.kind\) \|\| pendingCustomCliRemovalKinds\.has\(engine\.kind\) \|\| customCliSaving/);
  assert.equal((card.match(/disabled=\{isBusy\}/g) || []).length, 4, 'checkbox, redetect, edit and remove are disabled for same-engine work');
  assert.match(settings, /rollbackEngineToggle\(cur, kind, previousEnabled\)/);
  assert.match(fixture, /pendingEngineToggleKinds:\s*new Set<string>\(\)/);
  assert.match(settings, /onEnginesChanged\(\(snapshot\) =>[\s\S]*mergeEngineSnapshotPreservingPending\(cur, snapshot, pendingEngineToggleKindsRef\.current\)\)/);
});
