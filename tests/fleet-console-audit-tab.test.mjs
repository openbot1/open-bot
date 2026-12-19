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
  assert.ok(view.includes("callOpenBot<FleetAuditEventRecord[]>('fleet:audit', 'listFleetAudit', {})"));
  assert.ok(view.includes("callOpenBot<FleetAuditVerificationView>('fleet:audit-verify', 'verifyFleetAudit')"));
  assert.ok(view.includes('.slice(-50).reverse(),'), 'the correlated history is limited only after unresolved transactions are detected');
  assert.ok(view.includes('new Date(event.at).toLocaleString(getLocale())'));
  assert.ok(view.includes("role={auditVerification.ok ? 'status' : 'alert'}"));
  assert.ok(view.includes("t('fleetConsole.auditLoadError')"));
  assert.ok(view.includes("t('fleetConsole.auditVerifyError')"));
  assert.ok(view.includes("t('fleetConsole.auditDisclaimer')"), 'the local hash-chain limitation is explained');
  assert.ok(view.includes('setAuditEvents(null);'), 'refresh clears stale event data');
  const loadAudit = view.match(/const loadAudit = useCallback\(async \(\) => \{[\s\S]*?\n  \}, \[t\]\);/)?.[0] ?? '';
  const verifyAudit = view.match(/const verifyAudit = useCallback\(async \(\) => \{[\s\S]*?\n  \}, \[t\]\);/)?.[0] ?? '';
  assert.ok(loadAudit.includes('setAuditVerification(null);'), 'history refresh clears prior integrity status');
  assert.ok(loadAudit.includes('setAuditLoadError(null);'), 'history refresh clears only the history error');
  assert.ok(loadAudit.includes("setAuditLoadError(t('fleetConsole.auditLoadError'))"), 'history failures have their own localized state');
  assert.ok(verifyAudit.includes('setAuditVerifyError(null);'), 'verification clears only the verification error');
  assert.ok(verifyAudit.includes("setAuditVerifyError(t('fleetConsole.auditVerifyError'))"), 'verification failures have their own localized state');
  assert.ok(view.includes('auditLoadError && <p'), 'history error is announced separately');
  assert.ok(view.includes('auditVerifyError && <p'), 'verification error is announced separately');
  assert.match(view, /onClick=\{\(\) => void loadAudit\(\)\} disabled=\{auditLoading \|\| auditVerifying\}/, 'history refresh is disabled while either audit request is active');
  assert.match(view, /onClick=\{\(\) => void verifyAudit\(\)\} disabled=\{auditLoading \|\| auditVerifying\}/, 'verification is disabled while either audit request is active');
  assert.ok(!view.includes('auditError'), 'history and verification do not share one error state');
  assert.ok(view.includes("error && tab !== 'audit'"), 'overview errors do not hide the independent audit tab');
  assert.ok(view.includes("{tab === 'audit' && ("), 'audit remains available during overview loading failures');
  assert.ok(view.includes("const metadata = record['detail'] ?? {};"), 'only whitelisted transaction metadata is read from event details');
  assert.ok(view.includes('resolvedTransactions'), 'all returned transaction phases are correlated before limiting the displayed history');
  assert.ok(view.includes(String.raw`record.action.match(/\.(requested|applied|failed)$/)`), 'phase suffix parser must match an ordinary dot separator');
  assert.ok(view.includes('className="fleet-console-audit-phase"'), 'transaction phases have a dedicated status element');
  assert.ok(view.includes('aria-label={event.unresolved'), 'each phase badge has an accessible label');
  assert.ok(!view.includes("role={event.unresolved || event.phase"), 'individual timeline rows must not create dozens of live regions');
  const auditStyles = read('apps/desktop/src/renderer/components/FleetConsoleView.css');
  assert.ok(auditStyles.includes('.fleet-console-audit-event {'), 'audit transaction events have dedicated layout styles');
  assert.ok(auditStyles.includes('.fleet-console-audit-phase[data-phase="unresolved"]'), 'unresolved outcomes are styled as warnings');
  assert.ok(auditStyles.includes('.fleet-console-audit-phase[data-phase="applied"]'), 'applied outcomes have a distinct positive state');
  assert.ok(view.includes("event.phase === 'requested'"), 'requested transactions without a terminal event are identified as unresolved');
  assert.ok(view.includes("detailPhase === 'intent'"), 'quota write-ahead intents retain their own phase');
  assert.ok(view.includes("event.phase === 'intent'"), 'intent-only quota records can be distinguished from requested phases');
  assert.ok(view.includes("t('fleetConsole.auditPhaseIntent')"), 'intent-only quota records have a localized label');
  assert.ok(view.includes("t('fleetConsole.auditPhaseUnresolved')"), 'unresolved outcome has a localized label');
  assert.ok(view.includes("t('fleetConsole.auditUnresolvedSummary'"), 'one summary alert reports unresolved transactions in the visible history');
  assert.ok(view.includes("role=\"alert\"" ), 'the unresolved summary is announced once as an alert');
  assert.ok(view.includes('aria-label={event.unresolved'), 'individual phase badges use accessible names without becoming repeated live regions');
  assert.ok(view.includes("t('fleetConsole.auditTransaction')"), 'transaction ID is available for support/reconciliation');
  assert.ok(!view.includes('event.detail'), 'raw operational detail is never rendered or copied into view state');
  assert.ok(!view.includes('...record'), 'raw audit records are not spread into renderer state');
  assert.ok(main.includes("registerMainWindowIpcHandler('fleet:audit'"));
  assert.ok(main.includes("registerMainWindowIpcHandler('fleet:audit-verify'"));
  assert.ok(preload.includes("'fleet:audit': (payload) => ipcRenderer.invoke('fleet:audit', payload)"));
  assert.ok(preload.includes("'fleet:audit-verify': () => ipcRenderer.invoke('fleet:audit-verify')"));
  assert.ok(preload.includes("listFleetAudit: (payload) => ipcRenderer.invoke('fleet:audit', payload)"));
  assert.ok(preload.includes("verifyFleetAudit: () => ipcRenderer.invoke('fleet:audit-verify')"));
});

test('Fleet audit tab labels and states exist in every supported locale', () => {
  const locales = ['en', 'es', 'fr', 'ja', 'vi', 'zh'];
  const required = ["fleetConsole.tabAudit","fleetConsole.auditDisclaimer","fleetConsole.auditTitle","fleetConsole.auditSubtitle","fleetConsole.auditRefresh","fleetConsole.auditVerify","fleetConsole.auditVerified","fleetConsole.auditInvalid","fleetConsole.auditChecked","fleetConsole.auditBadLine","fleetConsole.auditLoadError","fleetConsole.auditVerifyError","fleetConsole.auditPhaseRequested","fleetConsole.auditPhaseApplied","fleetConsole.auditPhaseFailed","fleetConsole.auditPhaseUnresolved","fleetConsole.auditTransaction","fleetConsole.auditUnresolvedSummary","fleetConsole.noAuditEvents","fleetConsole.auditActor","fleetConsole.auditTarget"];
  let expectedKeyCount;
  for (const locale of locales) {
    const messages = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    const keys = Object.keys(messages);
    assert.deepEqual(keys, [...keys].sort(), locale + ' keys must remain globally sorted');
    expectedKeyCount ??= keys.length;
    assert.equal(keys.length, expectedKeyCount, locale + ' must retain the shared locale key count');
    for (const key of required) assert.equal(typeof messages[key], 'string', locale + ' is missing ' + key);
    assert.ok(messages['fleetConsole.auditUnresolvedSummary'].includes('{count}'), locale + ' must retain the count placeholder');
  }
});
