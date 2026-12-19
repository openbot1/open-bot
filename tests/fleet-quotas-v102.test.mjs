/**
 * Tests for per-bot resource quotas (packages/core/src/fleet/quotas.ts).
 *
 * Covers quota validation + CRUD, evaluation against measured usage
 * (ok / warning / breach / unknown, disabled quotas never enforced),
 * the CPU rate derived from cumulative CPU-second samples, usage
 * statistics, and the fleet-wide alert check.
 *
 * Run after building core:
 *   npm run build --workspace=@open-bot/core
 *   node --test tests/fleet-quotas-v102.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import * as fleetApi from '../packages/core/dist/fleet/index.js';

import {
  checkBotQuotas,
  cpuRateFromSamples,
  evaluateBotQuota,
  getBotQuota,
  getFleetQuotasPath,
  loadBotQuotas,
  readFleetAuditEvents,
  removeBotQuota,
  setBotQuota,
  verifyFleetAuditLog,
  summarizeBotUsage,
  validateBotQuota,
} from '../packages/core/dist/fleet/index.js';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-fleet-quotas-'));
}

const GB = 1024 ** 3;

function makeQuota(overrides = {}) {
  return {
    botId: 'bot-1',
    cpuCoresMax: 1,
    ramBytesMax: 1 * GB,
    diskBytesMax: 10 * GB,
    warnPercent: 0.8,
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: 'admin',
    ...overrides,
  };
}

function sample(botId, at, cpuSeconds, rssBytes, diskBytes) {
  return { workspaceId: botId, at, cpuSeconds, rssBytes, diskBytes, servicePid: 100 };
}

test('Fleet and Core public APIs do not expose the low-level quota snapshot writer', () => {
  assert.equal(fleetApi.saveBotQuotas, undefined);
  const coreIndex = fs.readFileSync(new URL('../packages/core/src/index.ts', import.meta.url), 'utf8');
  assert.equal(coreIndex.split('\n').some((line) => line.trim() === 'saveBotQuotas,'), false);
});

// --- validation + CRUD -----------------------------------------------------

test('quotas: validation rejects bad limits and thresholds', () => {
  assert.throws(() => validateBotQuota(makeQuota({ cpuCoresMax: 0 })), /cpuCoresMax/);
  assert.throws(() => validateBotQuota(makeQuota({ ramBytesMax: -1 })), /ramBytesMax/);
  assert.throws(() => validateBotQuota(makeQuota({ warnPercent: 1 })), /warnPercent/);
  assert.throws(() => validateBotQuota(makeQuota({ warnPercent: 0 })), /warnPercent/);
  assert.throws(() => validateBotQuota(makeQuota({ enabled: 'yes' })), /enabled/);
  assert.throws(() => validateBotQuota(makeQuota({ botId: '  ' })), /botId/);
  assert.doesNotThrow(() => validateBotQuota(makeQuota()));
});

test('quotas: set/get/remove/list, replace keeps one row per bot', () => {
  const dir = tmpDir();
  assert.deepEqual(loadBotQuotas(dir), []);
  const first = setBotQuota(
    dir,
    { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB },
    'admin',
  );
  assert.equal(first.warnPercent, 0.8);
  assert.equal(first.enabled, true);
  assert.equal(getBotQuota(dir, 'bot-1')?.cpuCoresMax, 1);
  setBotQuota(
    dir,
    { botId: 'bot-1', cpuCoresMax: 2, ramBytesMax: 2 * GB, diskBytesMax: 20 * GB, warnPercent: 0.5 },
    'admin',
  );
  assert.equal(loadBotQuotas(dir).length, 1);
  assert.equal(getBotQuota(dir, 'bot-1')?.cpuCoresMax, 2);
  assert.equal(getBotQuota(dir, 'bot-1')?.warnPercent, 0.5);
  const setEvents = readFleetAuditEvents(dir);
  assert.deepEqual(
    setEvents.map((event) => event.action),
    ['quota.set.requested', 'quota.set.applied', 'quota.set.requested', 'quota.set.applied'],
  );
  assert.deepEqual(verifyFleetAuditLog(dir), { ok: true, checked: 4 });
  assert.equal(setEvents[0].actor, 'admin');
  assert.equal(setEvents[0].target, 'bot:bot-1');
  assert.equal(setEvents[0].detail?.cpuCoresMax, 1);
  assert.equal(setEvents[0].detail?.phase, 'requested');
  assert.equal(setEvents[1].detail?.phase, 'applied');
  assert.equal(setEvents[0].detail?.transactionId, setEvents[1].detail?.transactionId);
  assert.throws(() => removeBotQuota(dir, 'bot-1', '  '), /removedBy/);
  assert.equal(getBotQuota(dir, 'bot-1')?.cpuCoresMax, 2, 'blank actor must not remove the stored quota');
  assert.equal(readFleetAuditEvents(dir).length, 4, 'rejected removal must not append audit events');
  assert.equal(removeBotQuota(dir, 'bot-1', 'admin'), true);
  assert.equal(removeBotQuota(dir, 'bot-1', 'admin'), false);
  assert.equal(getBotQuota(dir, 'bot-1'), undefined);
  const auditEvents = readFleetAuditEvents(dir);
  assert.deepEqual(
    auditEvents.map((event) => event.action),
    [
      'quota.set.requested', 'quota.set.applied',
      'quota.set.requested', 'quota.set.applied',
      'quota.remove.requested', 'quota.remove.applied',
    ],
  );
  assert.equal(auditEvents[4].actor, 'admin');
  assert.equal(auditEvents[4].target, 'bot:bot-1');
  assert.equal(auditEvents[4].detail?.phase, 'requested');
  assert.equal(auditEvents[5].detail?.phase, 'applied');
  assert.equal(auditEvents[4].detail?.transactionId, auditEvents[5].detail?.transactionId);
  assert.equal(auditEvents[4].detail?.cpuCoresMax, 2);
  assert.equal(auditEvents[4].detail?.ramBytesMax, 2 * GB);
  assert.equal(auditEvents[4].detail?.diskBytesMax, 20 * GB);
  assert.equal(auditEvents[4].detail?.warnPercent, 0.5);
  assert.equal(auditEvents[4].detail?.enabled, true);
  assert.deepEqual(verifyFleetAuditLog(dir), { ok: true, checked: 6 });
  assert.throws(
    () => setBotQuota(dir, { botId: 'bot-2', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB }, '  '),
    /updatedBy/,
  );
});

test('quotas: audit lock contention prevents quota persistence and removal', () => {
  const dir = tmpDir();
  const auditLock = path.join(dir, 'fleet.jsonl.lock');
  const lockMetadata = JSON.stringify({ pid: 999999, acquiredAt: new Date().toISOString() }) + '\n';
  try {
    fs.writeFileSync(auditLock, lockMetadata, 'utf8');
    assert.throws(
      () => setBotQuota(dir, { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: GB }, 'admin'),
      /locked by another writer/,
    );
    assert.equal(getBotQuota(dir, 'bot-1'), undefined, 'audit lock must block quota creation before state persistence');
    assert.deepEqual(loadBotQuotas(dir), []);
    assert.equal(fs.existsSync(getFleetQuotasPath(dir)), false);
    assert.equal(fs.existsSync(path.join(dir, 'fleet.jsonl')), false);

    fs.rmSync(auditLock, { force: true });
    setBotQuota(dir, { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: GB }, 'admin');
    fs.writeFileSync(auditLock, lockMetadata, 'utf8');
    assert.throws(() => removeBotQuota(dir, 'bot-1', 'admin'), /locked by another writer/);
    assert.equal(getBotQuota(dir, 'bot-1')?.cpuCoresMax, 1, 'audit lock must block quota removal before state persistence');
    assert.equal(loadBotQuotas(dir).length, 1);
  } finally {
    fs.rmSync(auditLock, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('quotas: write-ahead audit survives a failed atomic quota write', () => {
  const dir = tmpDir();
  const tempPath = `${getFleetQuotasPath(dir)}.tmp-${process.pid}`;
  const isFsFailure = (error) =>
    ['EACCES', 'EEXIST', 'EISDIR', 'EPERM'].includes(error?.code);

  // Force the atomic temp-file creation to fail after the audit intent has
  // been written. The quota state must remain unchanged, but the attempt is
  // recorded explicitly as an intent rather than a completed mutation.
  fs.mkdirSync(tempPath);
  assert.throws(
    () => setBotQuota(dir, { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB }, 'admin'),
    isFsFailure,
  );
  assert.deepEqual(loadBotQuotas(dir), []);
  let events = readFleetAuditEvents(dir);
  assert.deepEqual(events.map((event) => event.action), ['quota.set.requested', 'quota.set.failed']);
  assert.deepEqual(events.map((event) => event.detail?.phase), ['requested', 'failed']);
  assert.equal(events[0].detail?.transactionId, events[1].detail?.transactionId);
  assert.deepEqual(verifyFleetAuditLog(dir), { ok: true, checked: 2 });

  // A failed removal is equally visible while the prior quota remains intact.
  fs.rmSync(tempPath, { recursive: true, force: true });
  const saved = setBotQuota(
    dir,
    { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB },
    'admin',
  );
  fs.mkdirSync(tempPath);
  assert.throws(() => removeBotQuota(dir, 'bot-1', 'admin'), isFsFailure);
  assert.deepEqual(loadBotQuotas(dir), [saved]);
  events = readFleetAuditEvents(dir);
  assert.deepEqual(events.map((event) => event.action), [
    'quota.set.requested',
    'quota.set.failed',
    'quota.set.requested',
    'quota.set.applied',
    'quota.remove.requested',
    'quota.remove.failed',
  ]);
  assert.deepEqual(events.map((event) => event.detail?.phase), [
    'requested', 'failed', 'requested', 'applied', 'requested', 'failed',
  ]);
  for (const index of [0, 2, 4]) {
    assert.equal(events[index].detail?.transactionId, events[index + 1].detail?.transactionId);
  }
  assert.equal(typeof events[4].detail?.cpuCoresMax, 'number');
  assert.equal(typeof events[4].detail?.ramBytesMax, 'number');
  assert.equal(typeof events[4].detail?.diskBytesMax, 'number');
  assert.equal(new Set(events.map((event) => event.detail?.transactionId)).size, 3);
  assert.deepEqual(verifyFleetAuditLog(dir), { ok: true, checked: 6 });
});

test('quotas: an active quota mutation lock blocks set and remove before state changes', () => {
  const dir = tmpDir();
  const lockPath = `${getFleetQuotasPath(dir)}.mutation.lock`;
  const auditPath = path.join(dir, 'fleet.jsonl');
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, acquiredAt: new Date().toISOString() }) + '\n', 'utf8');

  assert.throws(
    () => setBotQuota(
      dir,
      { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB },
      'admin',
    ),
    /locked by another writer/,
  );
  assert.deepEqual(loadBotQuotas(dir), []);
  assert.equal(fs.existsSync(auditPath), false, 'a rejected quota writer must not append an intent');
  assert.equal(fs.existsSync(lockPath), true, 'a stale mutation lock is not auto-removed');

  fs.unlinkSync(lockPath);
  const original = setBotQuota(
    dir,
    { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB },
    'admin',
  );
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, acquiredAt: new Date().toISOString() }) + '\n', 'utf8');
  assert.throws(() => removeBotQuota(dir, 'bot-1', 'admin'), /locked by another writer/);
  assert.deepEqual(loadBotQuotas(dir), [original]);
  assert.deepEqual(readFleetAuditEvents(dir).map((event) => event.action), ['quota.set.requested', 'quota.set.applied']);
});

test('quotas: an active audit writer lock blocks set and remove before state changes', () => {
  const dir = tmpDir();
  const auditPath = path.join(dir, 'fleet.jsonl');
  const lockPath = `${auditPath}.lock`;

  // Simulate a different process holding the exclusive append lock.
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, acquiredAt: new Date().toISOString() }) + '\n', 'utf8');
  assert.throws(
    () => setBotQuota(
      dir,
      { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB },
      'admin',
    ),
    /locked by another writer/,
  );
  assert.deepEqual(loadBotQuotas(dir), []);
  assert.equal(fs.existsSync(auditPath), false, 'a rejected writer must not create the audit log');
  assert.equal(fs.existsSync(lockPath), true, 'a busy/stale lock is never removed automatically');
  assert.throws(() => readFleetAuditEvents(dir), /locked by another writer/);
  assert.throws(() => verifyFleetAuditLog(dir), /locked by another writer/);

  fs.unlinkSync(lockPath);
  const original = setBotQuota(
    dir,
    { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB },
    'admin',
  );
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, acquiredAt: new Date().toISOString() }) + '\n', 'utf8');
  assert.throws(() => removeBotQuota(dir, 'bot-1', 'admin'), /locked by another writer/);
  assert.deepEqual(loadBotQuotas(dir), [original]);
  assert.throws(() => readFleetAuditEvents(dir), /locked by another writer/);
  assert.throws(() => verifyFleetAuditLog(dir), /locked by another writer/);
  fs.unlinkSync(lockPath);
  assert.equal(verifyFleetAuditLog(dir).ok, true);
});

test('quotas: corrupt audit chain blocks set and remove before state changes', () => {
  const dir = tmpDir();
  const original = setBotQuota(
    dir,
    { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB },
    'admin',
  );
  const auditPath = path.join(dir, 'fleet.jsonl');
  const originalLog = fs.readFileSync(auditPath, 'utf8');
  const originalLines = originalLog.trimEnd().split(/\r?\n/);
  const corrupted = JSON.parse(originalLines[0]);
  corrupted.actor = 'tampered-actor';
  const corruptedLog = [JSON.stringify(corrupted), ...originalLines.slice(1)].join('\n') + '\n';
  fs.writeFileSync(auditPath, corruptedLog, 'utf8');

  assert.equal(verifyFleetAuditLog(dir).ok, false, 'fixture must contain a broken hash chain');
  assert.throws(
    () => setBotQuota(
      dir,
      { botId: 'bot-1', cpuCoresMax: 2, ramBytesMax: 2 * GB, diskBytesMax: 20 * GB },
      'admin',
    ),
    /existing hash chain failed verification/,
  );
  assert.deepEqual(loadBotQuotas(dir), [original], 'a corrupt audit chain must block quota replacement');
  assert.throws(
    () => removeBotQuota(dir, 'bot-1', 'admin'),
    /existing hash chain failed verification/,
  );
  assert.deepEqual(loadBotQuotas(dir), [original], 'a corrupt audit chain must block quota removal');
  assert.equal(fs.readFileSync(auditPath, 'utf8'), corruptedLog, 'rejected writes must not append');
});

test('quotas: audit append permission failure blocks set and remove before state changes', () => {
  const dir = tmpDir();
  const auditPath = path.join(dir, 'fleet.jsonl');
  const original = setBotQuota(
    dir,
    { botId: 'bot-1', cpuCoresMax: 1, ramBytesMax: GB, diskBytesMax: 10 * GB },
    'admin',
  );
  const auditMode = 0o600;
  fs.chmodSync(auditPath, 0o444);
  try {
    const isPermissionFailure = (error) => ['EACCES', 'EPERM'].includes(error?.code);
    assert.throws(
      () => setBotQuota(
        dir,
        { botId: 'bot-1', cpuCoresMax: 2, ramBytesMax: 2 * GB, diskBytesMax: 20 * GB },
        'admin',
      ),
      isPermissionFailure,
    );
    assert.deepEqual(loadBotQuotas(dir), [original], 'failed audit append must block quota replacement');
    assert.throws(() => removeBotQuota(dir, 'bot-1', 'admin'), isPermissionFailure);
    assert.deepEqual(loadBotQuotas(dir), [original], 'failed audit append must block quota removal');
  } finally {
    fs.chmodSync(auditPath, auditMode);
  }
  const events = readFleetAuditEvents(dir);
  assert.deepEqual(events.map((event) => event.action), ['quota.set.requested', 'quota.set.applied']);
  assert.deepEqual(verifyFleetAuditLog(dir), { ok: true, checked: 2 });
});

// --- evaluation ------------------------------------------------------------

test('quotas: evaluation reports ok / warning / breach per resource', () => {
  const quota = makeQuota();
  const ok = evaluateBotQuota(quota, { cpuCoresUsed: 0.5, ramBytesUsed: 0.5 * GB, diskBytesUsed: 5 * GB });
  assert.equal(ok.overall, 'ok');
  assert.deepEqual(
    ok.resources.map((r) => r.level),
    ['ok', 'ok', 'ok'],
  );
  const warning = evaluateBotQuota(quota, { cpuCoresUsed: 0.5, ramBytesUsed: 0.85 * GB, diskBytesUsed: 5 * GB });
  assert.equal(warning.overall, 'warning');
  assert.equal(warning.resources.find((r) => r.resource === 'ram')?.level, 'warning');
  assert.equal(warning.resources.find((r) => r.resource === 'ram')?.percent, 0.85);
  const breach = evaluateBotQuota(quota, { cpuCoresUsed: 1.5, ramBytesUsed: 0.5 * GB, diskBytesUsed: 10 * GB });
  assert.equal(breach.overall, 'breach');
  assert.equal(breach.resources.find((r) => r.resource === 'cpu')?.level, 'breach');
  assert.equal(breach.resources.find((r) => r.resource === 'disk')?.level, 'breach');
  // Exactly at the limit is a breach; exactly at warnPercent is a warning.
  assert.equal(
    evaluateBotQuota(quota, { cpuCoresUsed: 1, ramBytesUsed: null, diskBytesUsed: null }).overall,
    'breach',
  );
  assert.equal(
    evaluateBotQuota(quota, { cpuCoresUsed: 0.8, ramBytesUsed: null, diskBytesUsed: null }).overall,
    'warning',
  );
});

test('quotas: unmeasured usage is unknown, disabled quotas never enforce', () => {
  const quota = makeQuota();
  const unmeasured = evaluateBotQuota(quota, { cpuCoresUsed: null, ramBytesUsed: null, diskBytesUsed: null });
  assert.equal(unmeasured.overall, 'unknown');
  assert.ok(unmeasured.resources.every((r) => r.level === 'unknown' && r.percent === null));
  const disabled = evaluateBotQuota(makeQuota({ enabled: false }), {
    cpuCoresUsed: 99,
    ramBytesUsed: 99 * GB,
    diskBytesUsed: 99 * GB,
  });
  assert.equal(disabled.overall, 'unknown');
  assert.ok(disabled.resources.every((r) => r.level === 'unknown'));
});

// --- CPU rate from samples -------------------------------------------------

test('quotas: cpu rate is the delta of cumulative seconds over wall time', () => {
  assert.equal(cpuRateFromSamples([sample('b', 1000, 10, 100, 100)]), null);
  assert.equal(cpuRateFromSamples([sample('b', 1000, 10, 100, 100), sample('b', 11000, 15, 100, 100)]), 0.5);
  // Out-of-order samples are sorted first.
  assert.equal(cpuRateFromSamples([sample('b', 11000, 15, 100, 100), sample('b', 1000, 10, 100, 100)]), 0.5);
  // Zero / negative wall delta and backwards CPU counters give null, never a guess.
  assert.equal(cpuRateFromSamples([sample('b', 1000, 10, 100, 100), sample('b', 1000, 12, 100, 100)]), null);
  assert.equal(cpuRateFromSamples([sample('b', 1000, 15, 100, 100), sample('b', 11000, 10, 100, 100)]), null);
  // Null cpuSeconds samples are skipped.
  assert.equal(
    cpuRateFromSamples([
      sample('b', 1000, 10, 100, 100),
      sample('b', 6000, null, 100, 100),
      sample('b', 11000, 20, 100, 100),
    ]),
    1,
  );
});

// --- usage stats -----------------------------------------------------------

test('quotas: usage stats aggregate peaks, averages and totals', () => {
  const samples = [
    sample('bot-1', 1000, 10, 100, 1000),
    sample('bot-1', 2000, 20, 300, 2000),
    sample('bot-1', 3000, 30, 200, 1500),
    sample('bot-2', 2000, 5, 999, 999),
  ];
  const stats = summarizeBotUsage('bot-1', samples);
  assert.equal(stats.samples, 3);
  assert.equal(stats.peakRssBytes, 300);
  assert.equal(stats.avgRssBytes, 200);
  assert.equal(stats.peakDiskBytes, 2000);
  assert.equal(stats.cpuSecondsTotal, 20);
  assert.equal(stats.latestRssBytes, 200);
  assert.equal(stats.latestDiskBytes, 1500);
  assert.equal(summarizeBotUsage('bot-3', samples), null);
  const unmeasured = summarizeBotUsage('bot-1', [
    sample('bot-1', 1000, null, null, null),
    sample('bot-1', 2000, null, null, null),
  ]);
  assert.equal(unmeasured.peakRssBytes, null);
  assert.equal(unmeasured.cpuSecondsTotal, null);
});

// --- fleet-wide alert check -------------------------------------------------

test('quotas: checkBotQuotas returns warnings and breaches, newest first', () => {
  const quotas = [
    makeQuota({ botId: 'bot-1' }),
    makeQuota({ botId: 'bot-2' }),
    makeQuota({ botId: 'bot-3', enabled: false }),
  ];
  const samplesByBot = {
    'bot-1': [
      sample('bot-1', 1000, 10, 0.5 * GB, 5 * GB),
      sample('bot-1', 11000, 11, 0.9 * GB, 5 * GB),
    ],
    // bot-2 breaches disk; CPU rate is 0.1 cores (1s over 10s) — fine.
    'bot-2': [
      sample('bot-2', 1000, 10, 0.1 * GB, 9 * GB),
      sample('bot-2', 11000, 11, 0.1 * GB, 11 * GB),
    ],
    // Disabled quota: over every limit, still no alert.
    'bot-3': [sample('bot-3', 1000, 10, 99 * GB, 99 * GB)],
  };
  const alerts = checkBotQuotas(quotas, samplesByBot, 12000);
  assert.equal(alerts.length, 2);
  assert.deepEqual(
    alerts.map((a) => `${a.botId}:${a.resource}:${a.level}`),
    ['bot-1:ram:warning', 'bot-2:disk:breach'],
  );
  assert.equal(alerts[0].percent, 0.9);
  assert.equal(alerts[0].used, 0.9 * GB);
  assert.equal(alerts[0].limit, GB);
  // No quota / no samples / unmeasured => no alerts.
  assert.deepEqual(checkBotQuotas(quotas, {}, 12000), []);
  assert.deepEqual(checkBotQuotas([makeQuota()], { 'bot-1': [sample('bot-1', 1000, null, null, null)] }, 12000), []);
});
