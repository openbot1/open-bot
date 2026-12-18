import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Fleet Console sanitizes failures from main-process IPC', () => {
  const view = read('apps/desktop/src/renderer/components/FleetConsoleView.tsx');

  assert.ok(!view.includes('(err as Error).message'), 'raw IPC exception messages must never be rendered');
  assert.ok(view.includes("setError(t('fleetConsole.loadError'))"));
  assert.equal((view.match(/setActionError\(t\('fleetConsole\.actionError'\)\)/g) ?? []).length, 5);

  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const translations = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    assert.ok(translations['fleetConsole.actionError'], locale + ' missing sanitized Fleet action error');
  }
});

test('Fleet Console uses a scoped responsive workbench without changing IPC contracts', () => {
  const view = read('apps/desktop/src/renderer/components/FleetConsoleView.tsx');
  const styles = read('apps/desktop/src/renderer/components/FleetConsoleView.css');

  assert.ok(view.includes("import './FleetConsoleView.css'"));
  assert.ok(view.includes('className="fleet-console-workspace"'));
  assert.ok(view.includes('className="fleet-console-header"'));
  assert.ok(view.includes('className="fleet-console-tabs"'));
  for (const tab of ['bots', 'users', 'quotas', 'overview', 'schedule', 'v6']) {
    assert.ok(view.includes("aria-pressed={tab === '" + tab + "'}"), tab + ' tab exposes its selected state');
  }
  assert.ok(view.includes('className="fleet-console-bot-grid"'));
  assert.ok(view.includes('className="fleet-console-card fleet-console-bot-card"'));
  assert.ok(view.includes('className="fleet-console-usage-track"'));
  assert.ok(view.includes('role="meter"'));
  assert.ok(view.includes("aria-label={label}"));
  assert.ok(view.includes("usageBar(bot.ramUsedPercent, t('fleet.ram'))"));
  assert.ok(view.includes("usageBar(bot.diskUsedPercent, t('fleet.disk'))"));
  assert.ok(view.includes("callOpenBot<FleetConsoleOverviewView>('fleet:console-overview'"));
  assert.ok(view.includes("callOpenBot<FleetConsoleUserView[]>('fleet:console-users'"));
  assert.ok(view.includes("'fleet:quotas-set'"));
  assert.ok(view.includes("'fleet:console-add-user'"));
  assert.ok(view.includes("'fleet:console-remove-user'"));
  assert.ok(view.includes("if (!removed?.removed) throw new Error(t('fleetConsole.actionError'))"), 'quota removal must be confirmed before showing success');

  assert.ok(styles.includes('grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr))'));
  assert.ok(styles.includes('.fleet-console-tab--active'));
  assert.ok(styles.includes('@media (max-width: 760px)'));
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(styles.includes('@media (forced-colors: active)'));
});

test('Fleet Console serializes role changes with the shared mutation busy state', () => {
  const view = read('apps/desktop/src/renderer/components/FleetConsoleView.tsx');
  const roleHandler = view.match(/async function handleSetRole\\([\\s\\S]*?\\n  }(?=\\n\\n  async function handleRemoveUser)/)?.[0] ?? '';
  const roleSelect = view.match(/<select\\s+value=\\{user\\.role\\}[\\s\\S]*?\\/>/)?.[0] ?? '';

  assert.ok(roleHandler, 'role update handler must remain discoverable');
  assert.match(roleHandler, /setBusy\\(true\\)/, 'role updates must lock shared mutation controls while IPC is pending');
  assert.match(roleHandler, /finally\\s*\\{\\s*setBusy\\(false\\);\\s*\\}/, 'role updates must release the shared lock after success or failure');
  assert.match(roleSelect, /disabled=\\{busy\\}/, 'the role selector must be disabled while a role update is pending');
});
