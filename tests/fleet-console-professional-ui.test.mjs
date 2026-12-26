import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const fleetStyles = read('apps/desktop/src/renderer/components/FleetConsoleView.css');

test('Fleet subviews keep recoverable errors, truthful queue states and accessible actions', () => {
  const overview = read('apps/desktop/src/renderer/components/FleetOverviewTab.tsx');
  const schedule = read('apps/desktop/src/renderer/components/FleetScheduleTab.tsx');
  const fleetV6 = read('apps/desktop/src/renderer/components/FleetV6View.tsx');
  const styles = read('apps/desktop/src/renderer/components/FleetConsoleView.css');

  for (const source of [overview, fleetV6]) {
    assert.ok(source.includes('role="alert"'), 'load errors are announced');
    assert.ok(source.includes('role="status"'), 'loading state is announced');
    assert.ok(source.includes('disabled={loading}'), 'refresh cannot be spammed while loading');
    assert.ok(source.includes('onClick={() => void load()}'), 'refresh remains mounted with the view shell');
  }

  assert.ok(schedule.includes("setQueueError(t('fleetSchedule.queueLoadError'))"), 'queue read failures use localized copy without exposing raw IPC errors');
  assert.ok(schedule.includes("if (!data) throw new Error(t('fleetSchedule.queueLoadError'))"));
  assert.ok(schedule.includes('!queueLoading && !queueError && waiting.length === 0'), 'failed queue reads never render as an empty queue');
  assert.ok(schedule.includes("if (!claimed) throw new Error(t('fleetSchedule.queueActionError'))"));
  assert.ok(schedule.includes("if (!cancelled) throw new Error(t('fleetSchedule.queueActionError'))"));
  assert.ok(schedule.includes('disabled={queueLoading || busy}'), 'queue refresh is serialized');
  assert.ok(schedule.includes('disabled={busy} onClick={() => void handleClaim(q.id)}'));
  assert.ok(schedule.includes('disabled={busy} onClick={() => void handleCancel(q.id)}'));
  assert.ok(schedule.includes('aria-label={t(\'fleetSchedule.botIdPlaceholder\')}'), 'bot id input has an accessible name');
  assert.ok(schedule.includes('type="number" min="0" step="any"'), 'resource inputs expose numeric controls');
  assert.ok(schedule.includes("import { getLocale } from '../i18n';"));
  assert.ok(schedule.includes('new Date(q.requestedAt).toLocaleString(getLocale())'), 'queue timestamps use the active UI locale');
  assert.ok(fleetV6.includes("import { getLocale } from '../i18n';"));
  assert.ok(fleetV6.includes('new Date(at).toLocaleString(getLocale())'), 'incident timestamps use the active UI locale');
  assert.ok(styles.includes('.fleet-console-table-wrap:focus-visible'), 'keyboard-scrollable tables expose focus');
  assert.ok(fleetV6.includes('<th scope="col">'), 'data tables declare column headers');
});

test('Fleet Console uses a scoped responsive workbench without changing IPC contracts', () => {
  const view = read('apps/desktop/src/renderer/components/FleetConsoleView.tsx');
  const styles = read('apps/desktop/src/renderer/components/FleetConsoleView.css');
  const overview = read('apps/desktop/src/renderer/components/FleetOverviewTab.tsx');
  const schedule = read('apps/desktop/src/renderer/components/FleetScheduleTab.tsx');
  const fleetV6 = read('apps/desktop/src/renderer/components/FleetV6View.tsx');

  for (const source of [view, overview, schedule, fleetV6]) assert.ok(source.includes("import './FleetConsoleView.css'"));
  assert.ok(overview.includes('fleet-console-overview-card'));
  assert.ok(overview.includes('fleet-console-forecast-card'));
  assert.ok(schedule.includes('fleet-console-candidate-card'));
  assert.ok(schedule.includes('fleet-console-queue-card'));
  assert.ok(fleetV6.includes('fleet-console-table-wrap'));
  for (const label of ['botsTitle', 'group', 'queueTitle', 'timeslot']) {
    assert.ok(fleetV6.includes(`aria-label={t('fleetV6.${label}')}`));
  }
  assert.ok(view.includes("if (!removed?.removed) throw new Error(t('fleetConsole.actionError'))"), 'quota removal is confirmed before success is shown');
  assert.ok(fleetV6.includes('fleet-console-incident-list'));
  assert.ok(!overview.includes('style={{'));
  assert.ok(!schedule.includes('style={{'));
  assert.ok(!fleetV6.includes('style={{'));
  assert.ok(view.includes('className="fleet-console-workspace"'));
  assert.ok(view.includes('className="fleet-console-header"'));
  assert.ok(view.includes('role="tablist"'));
  assert.ok(view.includes('aria-orientation="horizontal"'));
  assert.ok(view.includes('role="tab"'));
  assert.ok(view.includes("aria-selected={tab === item}"));
  assert.ok(view.includes('aria-controls="fleet-console-tab-panel"'));
  assert.ok(view.includes('tabIndex={tab === item ? 0 : -1}'));
  assert.ok(view.includes('onKeyDown={handleTabKeyDown}'));
  for (const key of ["'ArrowRight'", "'ArrowLeft'", "'Home'", "'End'"]) {
    assert.ok(view.includes('case ' + key + ':'), 'Fleet tabs support ' + key);
  }
  assert.ok(view.includes("document.getElementById('fleet-console-tab-' + nextTab)?.focus()"));
  assert.ok(view.includes('role="tabpanel"'));
  assert.ok(view.includes("aria-labelledby={'fleet-console-tab-' + tab}"));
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

  assert.ok(styles.includes('grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr))'));
  assert.ok(styles.includes('.fleet-console-tab--active'));
  assert.ok(styles.includes('@media (max-width: 760px)'));
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(styles.includes('@media (forced-colors: active)'));
  assert.ok(styles.includes('.fleet-console-overview-card'));
  assert.ok(styles.includes('.fleet-console-candidate-card'));
  assert.ok(styles.includes('.fleet-console-table-wrap'));
});


test('Fleet Console add-user controls expose localized accessible names', () => {
  const view = read('apps/desktop/src/renderer/components/FleetConsoleView.tsx');
  assert.ok(view.includes("aria-label={t('fleetConsole.userIdPlaceholder')}"), 'user id input has a persistent accessible name');
  assert.ok(view.includes("aria-label={t('fleetConsole.displayNamePlaceholder')}"), 'display name input has a persistent accessible name');
  assert.ok(view.includes("aria-label={t('fleetConsole.role')} value={newRole}"), 'new-user role select has a localized accessible name');
});

function fleetCssRule(selector) {
  const start = fleetStyles.indexOf(selector);
  assert.notEqual(start, -1, `missing Fleet Console theme rule: ${selector}`);
  const open = fleetStyles.indexOf('{', start);
  const close = fleetStyles.indexOf('}', open);
  assert.ok(open >= 0 && close > open, `invalid CSS rule: ${selector}`);
  return fleetStyles.slice(open + 1, close);
}

function fleetRelativeLuminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((channel) => parseInt(channel, 16) / 255);
  const linear = channels.map((value) => (
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  ));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

test('Fleet Console muted and status text meet WCAG AA in all app themes', () => {
  const palettes = [
    { name: 'light', selector: '.fleet-console-workspace {', backgrounds: ['#ffffff', '#fbfcfd'] },
    { name: 'manual dark', selector: ':root[data-theme="dark"] .fleet-console-workspace {', backgrounds: ['#1a1d21', '#16181c'] },
    { name: 'system dark', selector: ':root:not([data-theme]) .fleet-console-workspace {', backgrounds: ['#1a1d21', '#16181c'] },
    { name: 'paper', selector: ':root[data-theme="paper"] .fleet-console-workspace {', backgrounds: ['#fffdf6', '#fbf8ef'] },
  ];
  for (const palette of palettes) {
    const rule = fleetCssRule(palette.selector);
    for (const token of ['muted', 'status-ok', 'status-warn', 'status-danger']) {
      const match = rule.match(new RegExp(`--fleet-console-${token}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
      assert.ok(match, `${palette.name} missing ${token} foreground`);
      const foreground = fleetRelativeLuminance(match[1]);
      for (const backgroundColor of palette.backgrounds) {
        const background = fleetRelativeLuminance(backgroundColor);
        const contrast = (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
        assert.ok(
          contrast >= 4.5,
          `${palette.name} ${token} contrast is ${contrast.toFixed(2)}:1 on ${backgroundColor}`,
        );
      }
    }
  }
  for (const token of ['--fleet-console-muted', '--fleet-console-status-ok', '--fleet-console-status-warn', '--fleet-console-status-danger']) {
    assert.ok(fleetStyles.includes(`var(${token})`) || fleetStyles.includes(token), `Fleet Console does not consume ${token}`);
  }
});
