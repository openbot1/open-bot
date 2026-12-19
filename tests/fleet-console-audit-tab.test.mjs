import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Fleet Console exposes a localized, read-only hash-verified audit timeline', () => {
  const view = read('apps/desktop/src/renderer/components/FleetConsoleView.tsx');
  const main = read('apps/desktop/src/main/main.ts');
  const preload = read('apps/desktop/src/main/preload.ts');
  assert.ok(view.includes("tab === 'audit'"));
  assert.ok(view.includes("aria-pressed={tab === 'audit'}"));
  assert.ok(view.includes("callOpenBot<FleetAuditEventView[]>('fleet:audit', 'listFleetAudit', {})"));
  assert.ok(view.includes("callOpenBot<FleetAuditVerificationView>('fleet:audit-verify', 'verifyFleetAudit')"));
  assert.ok(view.includes('events.slice(-50).reverse()'));
  assert.ok(view.includes('new Date(event.at).toLocaleString(getLocale())'));
  assert.ok(view.includes("role={auditVerification.ok ? 'status' : 'alert'}"));
  assert.ok(view.includes("t('fleetConsole.auditLoadError')"));
  assert.ok(view.includes("t('fleetConsole.auditDisclaimer')"), 'the local hash-chain limitation is explained');
  assert.ok(view.includes('setAuditEvents(null);'), 'refresh clears stale event data');
  const loadAudit = view.match(/const loadAudit = useCallback\\(async \\(\\) => \\{[\\s\\S]*?\\n  \\}, \\[t\\]\\);/)?.[0] ?? '';
  assert.ok(loadAudit.includes('setAuditVerification(null);'), 'history refresh clears prior integrity status');
  assert.ok(view.includes('setAuditVerification(null);'), 'verification clears stale prior status');
  assert.ok(view.includes("error && tab !== 'audit'"), 'overview errors do not hide the independent audit tab');
  assert.ok(view.includes("{tab === 'audit' && ("), 'audit remains available during overview loading failures');
  assert.ok(!view.includes('event.detail'), 'potentially sensitive detail is not rendered');
  assert.ok(main.includes("registerMainWindowIpcHandler('fleet:audit'"));
  assert.ok(main.includes("registerMainWindowIpcHandler('fleet:audit-verify'"));
  assert.ok(preload.includes("'fleet:audit': (payload) => ipcRenderer.invoke('fleet:audit', payload)"));
  assert.ok(preload.includes("'fleet:audit-verify': () => ipcRenderer.invoke('fleet:audit-verify')"));
  assert.ok(preload.includes("listFleetAudit: (payload) => ipcRenderer.invoke('fleet:audit', payload)"));
  assert.ok(preload.includes("verifyFleetAudit: () => ipcRenderer.invoke('fleet:audit-verify')"));
});

test('Fleet audit tab labels and states exist in every supported locale', () => {
  const locales = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];
  const required = ["fleetConsole.tabAudit","fleetConsole.auditDisclaimer","fleetConsole.auditTitle","fleetConsole.auditSubtitle","fleetConsole.auditRefresh","fleetConsole.auditVerify","fleetConsole.auditVerified","fleetConsole.auditInvalid","fleetConsole.auditChecked","fleetConsole.auditBadLine","fleetConsole.auditLoadError","fleetConsole.noAuditEvents","fleetConsole.auditActor","fleetConsole.auditTarget"];
  for (const locale of locales) {
    const messages = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    for (const key of required) assert.equal(typeof messages[key], 'string', locale + ' is missing ' + key);
  }
});
