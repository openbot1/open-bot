import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../apps/desktop/src/renderer/components/SettingsView.tsx', import.meta.url),
  'utf8',
);

const READERS = [
  ['loadSettings', 'settings'],
  ['loadUpdateStatus', 'updateStatus'],
  ['loadBrowserEgress', 'browserEgress'],
  ['loadVault', 'vault'],
  ['loadUsage', 'usage'],
  ['loadPerf', 'perf'],
  ['loadApi', 'api'],
  ['loadRegistry', 'registry'],
  ['loadOllama', 'ollama'],
  ['loadNoStorage', 'noStorage'],
  ['loadOnePasswordStatus', 'onePassword'],
  ['loadPlugins', 'plugins'],
  ['loadHooks', 'hooks'],
  ['loadHookCommands', 'hookCommands'],
  ['loadTestGate', 'testGate'],
  ['loadHookLog', 'hookLog'],
  ['loadAutoApproveRules', 'autoApprove'],
  ['loadEngines', 'engines'],
  ['loadLimits', 'limits'],
  ['loadDream', 'dream'],
];

test('Settings core section reads use independent mounted request tokens', () => {
  assert.ok(source.includes('const settingsReadGenerationRef = useRef<Record<string, number>>({});'));
  assert.ok(source.includes('const beginSettingsRead = (key: string): (() => boolean) => {'));
  for (const [name, key] of READERS) {
    const start = source.indexOf('const ' + name + ' = async');
    assert.ok(start >= 0, 'missing loader ' + name);
    const end = source.indexOf('\n  };', start);
    assert.ok(end > start, 'could not locate loader end ' + name);
    const body = source.slice(start, end);
    assert.ok(body.includes("beginSettingsRead('" + key + "')"), name + ' must own a request token');
    assert.ok(body.includes('if (!isCurrent()) return;') || body.includes('if (isCurrent())'), name + ' must guard completion');
  }
});

test('Settings startup pipeline stops after unmount and its live engine listener is guarded', () => {
  assert.match(source, /settingsMountedRef\.current = true;[\s\S]*return \(\) => \{[\s\S]*settingsMountedRef\.current = false;[\s\S]*Object\.keys\(settingsReadGenerationRef\.current\)/);
  assert.match(source, /const loadExtras = async \(\) => \{\s*if \(!settingsMountedRef\.current\) return;\s*await loadBrowserEgress\(\);\s*if \(!settingsMountedRef\.current\) return;\s*await loadVault\(\);/);
  assert.ok(source.includes('if (settingsMountedRef.current) setEngines(snapshot);'));
});

test('Settings Vault and API multi-stage reads stop after a stale first stage', () => {
  const vaultStart = source.indexOf('const loadVault = async');
  const vault = source.slice(vaultStart, source.indexOf('\n  };', vaultStart));
  assert.ok(vault.indexOf('if (!isCurrent()) return;') < vault.indexOf('getVaultStorageStatus'));
  const apiStart = source.indexOf('const loadApi = async');
  const api = source.slice(apiStart, source.indexOf('\n  };', apiStart));
  assert.ok(api.indexOf('if (!isCurrent()) return;') < api.indexOf("'api:webhooks-list'"));
});

test('Settings nested Vault storage-status fallback is guarded after unmount/supersession', () => {
  const start = source.indexOf('const loadVault = async');
  const end = source.indexOf('\\n  };', start);
  const body = source.slice(start, end);
  assert.ok(body.includes('if (!isCurrent()) return;'));
  assert.ok(body.includes('if (isCurrent()) setVaultStorageStatus(null);'));
  assert.ok(body.indexOf('if (!isCurrent()) return;') < body.lastIndexOf("setVaultError('')"));
});
