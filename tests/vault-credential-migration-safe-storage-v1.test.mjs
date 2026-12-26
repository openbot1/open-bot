/**
 * Vault credential namespace migration must not turn a weaker storage
 * environment into a startup failure or silently relocate secrets.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { auditCredentialNamespaces, migrateCredentials } from '../packages/core/dist/auth/index.js';
import { openVaultWithSafeStorage } from '../packages/core/dist/vault/index.js';

const dirs = [];
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-bot-vault-credential-migration-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) fs.rmSync(dirs.pop(), { recursive: true, force: true });
});

function fakeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (value) => Buffer.from(value, 'utf8'),
    decryptString: (value) => value.toString('utf8'),
  };
}

test('OS-backed storage: legacy credential namespaces migrate and source is removed after destination write', () => {
  const dir = tempDir();
  const storePath = path.join(dir, 'vault.json');
  const opened = openVaultWithSafeStorage({ storePath, safeStorage: fakeSafeStorage() });

  assert.equal(opened.status, 'available');
  opened.vault.setSecret('oauth', 'google', 'refresh-token-value');

  const report = migrateCredentials(opened.vault);

  assert.equal(report.moved.length, 1);
  assert.equal(opened.vault.getSecret('oauth-refresh', 'google'), 'refresh-token-value');
  assert.equal(opened.vault.hasSecret('oauth', 'google'), false);
});

test('LocalEncryptor fallback: migration refuses without one-write consent and preserves the source ciphertext', () => {
  const dir = tempDir();
  const storePath = path.join(dir, 'vault.json');
  const opened = openVaultWithSafeStorage({ storePath, safeStorage: fakeSafeStorage(false) });
  assert.equal(opened.status, 'degraded');
  const vault = opened.vault;
  vault.setSecret('oauth', 'google', 'refresh-token-value', { allowLocalFallback: true });
  const before = fs.readFileSync(storePath);

  assert.throws(
    () => migrateCredentials(vault),
    /explicit confirmation/i,
  );
  assert.equal(vault.getSecret('oauth', 'google'), 'refresh-token-value');
  assert.equal(vault.hasSecret('oauth-refresh', 'google'), false);
  assert.deepEqual(fs.readFileSync(storePath), before);
});

test('unavailable Vault: namespace audit remains read-only and preserves OS-keychain ciphertext', () => {
  const dir = tempDir();
  const storePath = path.join(dir, 'vault.json');
  const safeStorage = fakeSafeStorage(true);
  const protectedVault = openVaultWithSafeStorage({ storePath, safeStorage });
  assert.equal(protectedVault.status, 'available');
  protectedVault.vault.setSecret('oauth', 'google', 'keychain-only-refresh-token');

  const before = fs.readFileSync(storePath);
  const unavailable = openVaultWithSafeStorage({
    storePath,
    safeStorage: fakeSafeStorage(false),
  });

  assert.equal(unavailable.status, 'unavailable');
  assert.deepEqual(unavailable.vault.listSecrets('oauth'), ['google']);
  assert.deepEqual(auditCredentialNamespaces(unavailable.vault), [
    'oauth:google nên nằm ở oauth-refresh',
  ]);
  assert.deepEqual(fs.readFileSync(storePath), before);
  assert.throws(
    () => unavailable.vault.setSecret('oauth-refresh', 'google', 'must-not-overwrite'),
    /writes are disabled|unavailable/i,
  );
  assert.deepEqual(fs.readFileSync(storePath), before);
});

test('NO_STORAGE mode defers legacy API-key and namespace migrations until writes are durable', () => {
  const dir = tempDir();
  const storePath = path.join(dir, 'vault.json');
  const opened = openVaultWithSafeStorage({ storePath, safeStorage: fakeSafeStorage() });
  assert.equal(opened.status, 'available');
  opened.vault.setSecret('oauth', 'google', 'refresh-token-value');
  const before = fs.readFileSync(storePath);

  // Demonstrate why startup must skip migrateCredentials while NO_STORAGE is on:
  // the helper would mutate only this process's memory, not the durable store.
  opened.vault.setNoStorage(true);
  const attempted = migrateCredentials(opened.vault);
  assert.equal(attempted.moved.length, 0);
  assert.equal(attempted.skipped.length, 1);
  assert.equal(opened.vault.getSecret('oauth', 'google'), 'refresh-token-value');
  assert.equal(opened.vault.getSecret('oauth-refresh', 'google'), null);
  assert.deepEqual(fs.readFileSync(storePath), before);

  const restarted = openVaultWithSafeStorage({ storePath, safeStorage: fakeSafeStorage() });
  assert.equal(restarted.status, 'available');
  assert.equal(restarted.vault.getSecret('oauth', 'google'), 'refresh-token-value');
  assert.equal(restarted.vault.getDurableSecret('oauth-refresh', 'google'), null);

  const main = fs.readFileSync(path.join(process.cwd(), 'apps/desktop/src/main/main.ts'), 'utf8');
  assert.match(main, /if \(vaultStorageStatus === 'available' && !vault\.isNoStorage\(\)\)/);

  const apiStart = main.indexOf('function migrateApiKeysToVault(): void {');
  const apiEnd = main.indexOf('\n}', apiStart);
  assert.ok(apiStart >= 0 && apiEnd > apiStart, 'legacy API-key migration function must exist');
  const apiMigration = main.slice(apiStart, apiEnd);
  const noStorageGuard = apiMigration.indexOf('if (vault.isNoStorage())');
  const providerLoop = apiMigration.indexOf('for (const [id, p] of Object.entries(settings.providers))');
  const clearLegacyValue = apiMigration.indexOf("p.apiKey = ''");
  assert.ok(noStorageGuard >= 0 && noStorageGuard < providerLoop, 'NO_STORAGE must return before reading/writing legacy API keys');
  assert.ok(noStorageGuard < clearLegacyValue, 'NO_STORAGE must return before clearing settings.json API keys');
  assert.match(apiMigration, /Deferred legacy API-key migration because NO_STORAGE is enabled; settings\.json values were preserved/);
});

test('desktop startup defers namespace migration outside the OS-backed state and exposes pending status in Settings', () => {
  const root = process.cwd();
  const main = fs.readFileSync(path.join(root, 'apps/desktop/src/main/main.ts'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'apps/desktop/src/main/preload.ts'), 'utf8');
  const globalTypes = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/global.d.ts'), 'utf8');
  const security = fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/components/SettingsSecurityTab.tsx'), 'utf8');

  assert.match(
    main,
    /if \(vaultStorageStatus === 'available' && !vault\.isNoStorage\(\)\) \{\s*try \{\s*migration = migrateCredentials\(vault\);/,
  );
  assert.match(
    main,
    /if \(credentialMigrationStatus !== 'attention' \|\| pendingMigrationCount === 0\) \{\s*credentialMigrationStatus = pendingMigrationCount > 0 \? 'deferred' : 'complete';\s*\}/,
    'storage status refresh preserves attention only while legacy credentials still need recovery',
  );
  assert.match(main, /else if \(vaultStorageStatus !== 'available' \|\| vault\.isNoStorage\(\)\) \{\s*credentialMigrationStatus = 'deferred';/);
  assert.match(
    main,
    /credentialMigration:\s*\{\s*status:\s*credentialMigrationStatus,\s*pendingCount:\s*pendingMigrationCount,/,
  );
  assert.match(preload, /credentialMigration: \{ status: 'complete' \| 'deferred' \| 'attention'; pendingCount: number \}/);
  assert.match(globalTypes, /credentialMigration: \{ status: 'complete' \| 'deferred' \| 'attention'; pendingCount: number \}/);
  assert.ok(security.includes('data-testid="vault-credential-migration-pending"'));
  assert.ok(security.includes('data-testid="vault-credential-migration-attention"'));
  assert.ok(security.includes("t('settings.vaultCredentialMigrationDeferred', { count: vaultStorageStatus.credentialMigration.pendingCount })"));
  assert.ok(security.includes("t('settings.vaultCredentialMigrationAttention', { count: vaultStorageStatus.credentialMigration.pendingCount })"));
});

test('session-only Vault values are promoted to durable storage before legacy migration may clear its source', () => {
  const dir = tempDir();
  const storePath = path.join(dir, 'vault.json');
  const opened = openVaultWithSafeStorage({ storePath, safeStorage: fakeSafeStorage() });
  opened.vault.setSecret('provider', 'openai', 'legacy-provider-key', { saveToVault: false });
  assert.equal(opened.vault.getSecret('provider', 'openai'), 'legacy-provider-key');
  assert.equal(opened.vault.getDurableSecret('provider', 'openai'), null);

  // A normal setSecret call must promote the session-only shadow into the
  // durable store; a newly opened Vault must still read it after restart.
  opened.vault.setSecret('provider', 'openai', 'legacy-provider-key');
  assert.equal(opened.vault.getDurableSecret('provider', 'openai'), 'legacy-provider-key');
  const restarted = openVaultWithSafeStorage({ storePath, safeStorage: fakeSafeStorage() });
  assert.equal(restarted.vault.getSecret('provider', 'openai'), 'legacy-provider-key');
});

test('durable-only Vault read ignores a conflicting session-only shadow', () => {
  const dir = tempDir();
  const storePath = path.join(dir, 'vault.json');
  const opened = openVaultWithSafeStorage({ storePath, safeStorage: fakeSafeStorage() });
  opened.vault.setSecret('provider', 'openai', 'persisted-key');
  opened.vault.setSecret('provider', 'openai', 'temporary-shadow', { saveToVault: false });

  assert.equal(opened.vault.getSecret('provider', 'openai'), 'temporary-shadow');
  assert.equal(opened.vault.getDurableSecret('provider', 'openai'), 'persisted-key');
});

test('durable-only Vault read ignores a NO_STORAGE in-memory shadow', () => {
  const dir = tempDir();
  const storePath = path.join(dir, 'vault.json');
  const opened = openVaultWithSafeStorage({ storePath, safeStorage: fakeSafeStorage() });
  opened.vault.setSecret('provider', 'openai', 'persisted-key');
  opened.vault.setNoStorage(true);
  opened.vault.setSecret('provider', 'openai', 'no-storage-shadow');

  assert.equal(opened.vault.getSecret('provider', 'openai'), 'no-storage-shadow');
  assert.equal(opened.vault.getDurableSecret('provider', 'openai'), 'persisted-key');
});

test('durable-only Vault read treats expired entries as absent without rewriting the store', () => {
  const dir = tempDir();
  const storePath = path.join(dir, 'vault.json');
  const opened = openVaultWithSafeStorage({ storePath, safeStorage: fakeSafeStorage() });
  const originalNow = Date.now;
  const savedAt = originalNow();

  try {
    Date.now = () => savedAt;
    opened.vault.setSecret('provider', 'openai', 'short-lived-key', { maxAgeMs: 1_000 });
    const before = fs.readFileSync(storePath);
    Date.now = () => savedAt + 1_000;
    assert.equal(opened.vault.getDurableSecret('provider', 'openai'), null);
    assert.deepEqual(
      fs.readFileSync(storePath),
      before,
      'a durable-only expiry check must not purge, rotate or rewrite ciphertext',
    );
  } finally {
    Date.now = originalNow;
  }
});

test('legacy API-key migration only runs with OS-backed storage available', () => {
  const root = process.cwd();
  const main = fs.readFileSync(path.join(root, 'apps/desktop/src/main/main.ts'), 'utf8');
  const apiStart = main.indexOf('function migrateApiKeysToVault(): void {');
  const apiEnd = main.indexOf('\n}', apiStart);
  assert.ok(apiStart >= 0 && apiEnd > apiStart);
  const migration = main.slice(apiStart, apiEnd);
  const storageGuard = migration.indexOf("if (vaultStorageStatus !== 'available')");
  const providerLoop = migration.indexOf('for (const [id, p] of Object.entries(settings.providers))');
  const clearSource = migration.indexOf("p.apiKey = ''");
  assert.ok(storageGuard >= 0 && storageGuard < providerLoop && storageGuard < clearSource,
    'degraded/unavailable storage must defer before reading or clearing legacy source values');
  assert.ok(migration.includes('OS-backed Vault storage is unavailable; settings.json values were preserved'));
});

test('legacy API-key migration preserves source on destination conflict and writes durably before clearing', () => {
  const root = process.cwd();
  const main = fs.readFileSync(path.join(root, 'apps/desktop/src/main/main.ts'), 'utf8');
  const apiStart = main.indexOf('function migrateApiKeysToVault(): void {');
  const apiEnd = main.indexOf('\n}', apiStart);
  assert.ok(apiStart >= 0 && apiEnd > apiStart);
  const migration = main.slice(apiStart, apiEnd);
  const readDestination = migration.indexOf("vault.getSecret('provider', id)");
  const liveConflictGuard = migration.indexOf('existing !== null && existing !== key');
  const durableRead = migration.indexOf("vault.getDurableSecret('provider', id)");
  const durableConflictGuard = migration.indexOf('durableExisting !== null && durableExisting !== key');
  const durableWrite = migration.indexOf("vault.setSecret('provider', id, key)");
  const clearSource = migration.indexOf("p.apiKey = ''");
  assert.ok(readDestination >= 0 && readDestination < liveConflictGuard);
  assert.ok(liveConflictGuard < durableRead && durableRead < durableConflictGuard);
  assert.ok(durableConflictGuard < durableWrite && durableWrite < clearSource,
    'live and durable destinations must be checked and durable storage established before clearing legacy settings');
  assert.ok(migration.includes('active Vault value conflicts with settings.json; source was preserved'));
  assert.ok(migration.includes('durable Vault value conflicts with settings.json; source was preserved'));
});

test('NO_STORAGE legacy API keys remain visible as pending migration without exposing their values', () => {
  const root = process.cwd();
  const main = fs.readFileSync(path.join(root, 'apps/desktop/src/main/main.ts'), 'utf8');

  assert.match(main, /function countLegacyApiKeysInSettings\(\): number/);
  assert.match(main, /typeof provider\.apiKey === 'string' && provider\.apiKey\.trim\(\)\.length > 0/);
  assert.match(main, /function pendingCredentialMigrationCount\(\): number/);
  assert.match(main, /return countLegacyApiKeysInSettings\(\) \+ auditCredentialNamespaces\(vault\)\.length/);
  const statusStart = main.indexOf("registerMainWindowIpcHandler('vault:get-storage-status'");
  const statusEnd = main.indexOf("registerMainWindowIpcHandler('vault:list'", statusStart);
  assert.ok(statusStart >= 0 && statusEnd > statusStart, 'Vault status handler must exist');
  const statusHandler = main.slice(statusStart, statusEnd);
  assert.equal(
    (statusHandler.match(/pendingCredentialMigrationCount\(\)/g) ?? []).length,
    1,
    'status and count must share a single pending-migration snapshot',
  );
  assert.match(statusHandler, /const pendingMigrationCount = pendingCredentialMigrationCount\(\)/);
  assert.match(
    statusHandler,
    /if \(credentialMigrationStatus !== 'attention' \|\| pendingMigrationCount === 0\) \{\s*credentialMigrationStatus = pendingMigrationCount > 0 \? 'deferred' : 'complete';\s*\}/,
    'a status refresh may update complete/deferred but must preserve a migration failure requiring attention',
  );
  assert.match(statusHandler, /pendingCount: pendingMigrationCount/);
  // Migration metadata contains counts only, never legacy API-key values.
  assert.doesNotMatch(
    main.slice(main.indexOf('function pendingCredentialMigrationCount'), main.indexOf('function migrateApiKeysToVault')),
    /secret:/i,
  );
});

test('safe-storage status refresh preserves attention while credentials remain pending', () => {
  const main = fs.readFileSync(path.join(process.cwd(), 'apps/desktop/src/main/main.ts'), 'utf8');
  const statusStart = main.indexOf("registerMainWindowIpcHandler('vault:get-storage-status'");
  const statusEnd = main.indexOf("registerMainWindowIpcHandler('vault:list'", statusStart);
  assert.ok(statusStart >= 0 && statusEnd > statusStart, 'Vault status handler must exist');
  const statusHandler = main.slice(statusStart, statusEnd);

  assert.match(main, /credentialMigrationStatus = 'attention';/,
    'startup must retain an explicit attention state when durable migration fails');
  assert.match(
    statusHandler,
    /if \(credentialMigrationStatus !== 'attention' \|\| pendingMigrationCount === 0\) \{\s*credentialMigrationStatus = pendingMigrationCount > 0 \? 'deferred' : 'complete';\s*\}/,
    'refresh must not downgrade a failed migration to ordinary deferral',
  );
  assert.match(statusHandler, /pendingCount: pendingMigrationCount/);
});

test('Vault migration warning translations are valid JSON and present in every supported locale', () => {
  const root = process.cwd();
  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const file = path.join(root, 'apps/desktop/src/renderer/i18n/locales', locale + '.json');
    const messages = JSON.parse(fs.readFileSync(file, 'utf8'));
    const keys = Object.keys(messages);
    assert.deepEqual(keys, [...keys].sort(), locale + ' locale keys must remain alphabetically sorted');
    assert.equal(typeof messages['settings.vaultCredentialMigrationDeferred'], 'string', locale);
    assert.ok(messages['settings.vaultCredentialMigrationDeferred'].includes('{count}'), locale);
    assert.equal(typeof messages['settings.vaultCredentialMigrationAttention'], 'string', locale);
    assert.ok(messages['settings.vaultCredentialMigrationAttention'].includes('{count}'), locale);
  }
});
