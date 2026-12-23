import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { clearStoresForNoStorageWithStatus, composerDraftsStore, setClientPersistenceAllowed, uiLayoutStore } from '../apps/desktop/src/renderer/store/persistedStore.ts';
import { PersistedStore as CorePersistedStore } from '../packages/core/src/client/persistedStore.ts';
import { resolveSidebarCollapsed, shouldPersistSidebarPreference } from '../apps/desktop/src/renderer/store/sidebarLayout.ts';
import { isVaultNoStorageStatus } from '../apps/desktop/src/renderer/store/vaultPolicy.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');


test('Vault NO_STORAGE IPC status must contain a real boolean before enabling persistence', () => {
  assert.equal(isVaultNoStorageStatus({ enabled: true }), true);
  assert.equal(isVaultNoStorageStatus({ enabled: false }), true);
  assert.equal(isVaultNoStorageStatus(null), false);
  assert.equal(isVaultNoStorageStatus(undefined), false);
  assert.equal(isVaultNoStorageStatus({}), false);
  assert.equal(isVaultNoStorageStatus({ enabled: undefined }), false);
  assert.equal(isVaultNoStorageStatus({ enabled: 'false' }), false);
  assert.equal(isVaultNoStorageStatus({ enabled: 0 }), false);
});

test('sidebar layout preference wins over viewport defaults and narrow first-run windows collapse', () => {
  assert.equal(resolveSidebarCollapsed({}, 700), true, 'narrow first-run window starts collapsed');
  assert.equal(resolveSidebarCollapsed({}, 1000), false, 'wide first-run window starts expanded');
  assert.equal(resolveSidebarCollapsed({ sidebarCollapsed: false }, 700), false, 'saved expanded choice wins on narrow window');
  assert.equal(resolveSidebarCollapsed({ sidebarCollapsed: true }, 1400), true, 'saved collapsed choice wins on wide window');
  assert.equal(resolveSidebarCollapsed({ sidebarCollapsed: 'invalid' }, 1000), false, 'invalid preference falls back safely');
});

test('responsive first-run defaults are not persisted until the user chooses a layout', () => {
  assert.equal(shouldPersistSidebarPreference(false, false), false, 'Vault policy must allow persistence first');
  assert.equal(shouldPersistSidebarPreference(true, false), false, 'viewport-derived first-run state is not a user choice');
  assert.equal(shouldPersistSidebarPreference(false, true), false, 'an early user choice waits for verified Vault policy');
  assert.equal(shouldPersistSidebarPreference(true, true), true, 'an explicit choice is persisted once policy allows it');
});

test('NO_STORAGE closes every renderer client-persistence writer, including composer drafts', () => {
  const storage = new Map();
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: (key) => storage.delete(key),
      },
    },
  });

  try {
    setClientPersistenceAllowed(false);
    assert.equal(uiLayoutStore.save({ sidebarCollapsed: true }), false);
    composerDraftsStore.create({ botId: 'bot-1', text: 'temporary draft' });
    assert.equal(storage.has('open-bot:ui-layout'), false, 'unknown/NO_STORAGE policy blocks layout writes');
    assert.equal(storage.has('open-bot:composer-drafts'), false, 'unknown/NO_STORAGE policy blocks composer-draft writes');
    assert.equal(composerDraftsStore.list().length, 0, 'blocked draft writes do not become persisted entries');

    setClientPersistenceAllowed(true);
    composerDraftsStore.create({ botId: 'bot-1', text: 'persisted draft' });
    assert.equal(composerDraftsStore.list().length, 1, 'verified normal Vault mode allows draft persistence');

    const cleared = clearStoresForNoStorageWithStatus();
    assert.deepEqual(cleared.failed, []);
    assert.ok(cleared.cleared.includes('open-bot:composer-drafts'));
    assert.equal(storage.has('open-bot:composer-drafts'), false);

    composerDraftsStore.create({ botId: 'bot-1', text: 'must remain in memory only' });
    assert.equal(storage.has('open-bot:composer-drafts'), false, 'clearing stores also keeps later writes blocked');
  } finally {
    setClientPersistenceAllowed(false);
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  }
});

test('ui-layout persisted store round-trips the sidebar preference as a global client setting', () => {
  const storage = new Map();
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: (key) => storage.delete(key),
      },
    },
  });

  try {
    setClientPersistenceAllowed(true);
    assert.deepEqual(uiLayoutStore.load(), {}, 'missing layout preference uses the responsive first-run fallback');
    assert.equal(uiLayoutStore.save({ sidebarCollapsed: true }), true);
    assert.deepEqual(uiLayoutStore.load(), { sidebarCollapsed: true });

    const envelope = JSON.parse(storage.get('open-bot:ui-layout'));
    assert.equal(envelope.schemaVersion, 1);
    assert.equal(envelope.scope, 'client-persisted');
    assert.equal(envelope.accountSensitive, false, 'layout must survive account switches');
    assert.deepEqual(envelope.value, { sidebarCollapsed: true });

    assert.equal(uiLayoutStore.save({ sidebarCollapsed: false }), true);
    assert.deepEqual(uiLayoutStore.load(), { sidebarCollapsed: false });

    const cleared = clearStoresForNoStorageWithStatus();
    assert.deepEqual(cleared.failed, [], 'all client-persisted keys should clear when storage is writable');
    assert.ok(cleared.cleared.includes('open-bot:ui-layout'));
    assert.equal(storage.has('open-bot:ui-layout'), false, 'NO_STORAGE clears the persisted layout envelope');
    assert.deepEqual(uiLayoutStore.load(), {}, 'cleared layout returns to the responsive first-run fallback');
  } finally {
    setClientPersistenceAllowed(false);
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      delete globalThis.window;
    }
  }
});

test('core PersistedStore loadWithStatus reports blocked, corrupt and incompatible storage', () => {
  const reports = [];
  let raw = null;
  let blocked = false;
  const storage = {
    getItem() {
      if (blocked) throw new Error('storage access denied');
      return raw;
    },
    setItem(_key, value) { raw = value; },
    removeItem() { throw new Error('storage removal denied'); },
  };
  const store = new CorePersistedStore({
    key: 'core:test-layout',
    schemaVersion: 2,
    scope: 'client-persisted',
    accountSensitive: false,
    defaultValue: { sidebarCollapsed: false },
  }, storage, (report) => reports.push(report));

  blocked = true;
  assert.deepEqual(store.loadWithStatus(), {
    value: { sidebarCollapsed: false },
    ok: false,
  });
  assert.equal(store.load().sidebarCollapsed, false, 'legacy load remains value-only and backward-compatible');

  blocked = false;
  raw = '{invalid-json';
  assert.equal(store.loadWithStatus().ok, false);

  raw = JSON.stringify({
    schemaVersion: 1,
    scope: 'client-persisted',
    accountSensitive: false,
    value: { sidebarCollapsed: true },
  });
  assert.equal(store.loadWithStatus().ok, false, 'unknown old schema must not be reported as reliable without a migration');
  assert.ok(reports.some((report) => report.operation === 'load'));
  assert.equal(store.clear(), false, 'failed removal must be visible to the caller');
  assert.ok(reports.some((report) => report.operation === 'clear'));
});

test('ui-layout loadWithStatus exposes blocked and corrupt storage instead of hiding failures', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const storage = {
    getItem() { throw new Error('storage access denied'); },
    setItem() { throw new Error('storage access denied'); },
    removeItem() { throw new Error('storage access denied'); },
  };
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: storage },
  });

  try {
    const blocked = uiLayoutStore.loadWithStatus();
    assert.equal(blocked.ok, false);
    assert.deepEqual(blocked.value, {});

    storage.getItem = () => '{invalid-json';
    const corrupt = uiLayoutStore.loadWithStatus();
    assert.equal(corrupt.ok, false);
    assert.deepEqual(corrupt.value, {});
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  }
});

test('NO_STORAGE clear reports client-persisted keys that could not be removed', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const values = new Map([['open-bot:ui-layout', 'existing-layout']]);
  let denyRemoval = true;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: (key) => {
          if (key === 'open-bot:ui-layout' && denyRemoval) throw new Error('storage removal denied');
          values.delete(key);
        },
      },
    },
  });

  try {
    setClientPersistenceAllowed(true);
    const result = clearStoresForNoStorageWithStatus();
    assert.ok(result.failed.includes('open-bot:ui-layout'));
    assert.ok(!result.cleared.includes('open-bot:ui-layout'));
    assert.equal(values.has('open-bot:ui-layout'), true, 'failed removal must remain visible to the caller');
    assert.equal(
      uiLayoutStore.save({ sidebarCollapsed: false }),
      false,
      'a failed deletion must not reopen the write gate or allow the key to be repopulated',
    );
    assert.equal(values.get('open-bot:ui-layout'), 'existing-layout');

    // The OFF transition must retry a prior failed purge before reopening writes.
    denyRemoval = false;
    const retried = clearStoresForNoStorageWithStatus();
    assert.deepEqual(retried.failed, []);
    assert.ok(retried.cleared.includes('open-bot:ui-layout'));
    assert.equal(values.has('open-bot:ui-layout'), false, 'stale persisted preference is removed before re-enable');
    setClientPersistenceAllowed(true);
    assert.equal(uiLayoutStore.loadWithStatus().ok, true);
    assert.equal(uiLayoutStore.load().sidebarCollapsed, undefined, 'the old value must not reappear after the retry');
  } finally {
    setClientPersistenceAllowed(false);
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  }
});

test('App gates sidebar persistence on the Vault NO_STORAGE policy and saves user toggles', () => {
  const app = readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
  const settings = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/SettingsView.tsx'), 'utf8');
  const securityTab = readFileSync(path.join(root, 'apps/desktop/src/renderer/components/SettingsSecurityTab.tsx'), 'utf8');

  assert.ok(app.includes("import { clearStoresForNoStorageWithStatus, setClientPersistenceAllowed, uiLayoutStore } from './store/persistedStore';"));
  assert.ok(app.includes('handleNoStorageChange'));
  assert.ok(app.includes("import { resolveSidebarCollapsed, shouldPersistSidebarPreference } from './store/sidebarLayout';"));
  assert.ok(app.includes("import { isVaultNoStorageStatus } from './store/vaultPolicy';"));
  assert.ok(app.includes('if (!isVaultNoStorageStatus(status))'));
  assert.ok(app.includes('if (enabled === null)'));
  assert.match(
    app,
    /useState\(\(\) => resolveSidebarCollapsed\(\s*\{\},\s*typeof window !== 'undefined' \? window\.innerWidth : Number\.POSITIVE_INFINITY,/,
  );
  assert.ok(app.includes('window.openBot.getVaultNoStorage()'));
  assert.ok(app.includes('if (enabled) {'));
  assert.ok(app.includes('clearStoresForNoStorageWithStatus()'));
  assert.ok(app.includes('cleared.failed.length > 0'));
  assert.ok(app.includes('const noStorageClearPendingRef = useRef(false);'));
  assert.ok(app.includes('if (noStorageClearPendingRef.current)'));
  assert.ok(app.includes('const retried = clearStoresForNoStorageWithStatus();'));
  assert.ok(app.includes('noStorageClearPendingRef.current = retried.failed.length > 0;'));
  assert.ok(app.indexOf('if (noStorageClearPendingRef.current)') < app.indexOf('const saved = uiLayoutStore.loadWithStatus();'));
  assert.ok(app.includes('uiLayoutStore.loadWithStatus()'));
  assert.ok(app.includes('if (!saved.ok)'));
  assert.ok(app.includes('a failed preference read'));
  assert.ok(app.includes('if (shouldPersistSidebarPreference(sidebarPersistenceAllowed, sidebarTouchedRef.current))'));
  assert.ok(app.includes('setClientPersistenceAllowed(false);'));
  assert.ok(app.includes('setClientPersistenceAllowed(true);'));
  assert.ok(app.includes('onToggleCollapse={toggleSidebarCollapsed}'));
  assert.ok(app.includes('sidebarTouchedRef.current = true'));
  assert.ok(app.includes('noStoragePolicyVersionRef.current !== policyVersion'));

  assert.ok(settings.includes('onNoStorageChange?: (enabled: boolean | null) => void;'));
  assert.ok(settings.includes("import { isVaultNoStorageStatus } from '../store/vaultPolicy';"));
  assert.ok(settings.includes('if (isVaultNoStorageStatus(res))'));
  assert.ok(settings.includes('if (!isVaultNoStorageStatus(status))'));
  assert.ok(settings.includes('onNoStorageChange?.(null);'));
  assert.ok(settings.includes('onNoStorageChange?.(res.enabled);'));
  assert.ok(settings.includes('const noStorageOperationVersionRef = useRef(0);'));
  assert.ok(settings.includes('operationVersion !== noStorageOperationVersionRef.current'));
  assert.ok(settings.includes('Number.isInteger(status.pendingSecrets)'), 'turning NO_STORAGE off requires a verified pending-secret count');
  assert.ok(settings.indexOf('if (enabled) onNoStorageChange?.(true);') < settings.indexOf("'vault:set-nostorage'"), 'turning NO_STORAGE on must disable client writes before the async Vault mutation');
  assert.ok(!settings.includes('noStorageLoadedOnce'), 'stale one-shot load state is replaced by request generations');
  assert.ok(securityTab.includes('disabled={noStorageLoading || Boolean(noStorageError)}'));
  assert.ok(!settings.includes('clearStoresForNoStorage'), 'App owns renderer-store clearing to avoid duplicate clears');
  assert.ok(app.includes('onNoStorageChange={handleNoStorageChange}'));
});
