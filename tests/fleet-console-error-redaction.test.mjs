import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const files = {
  console: read('apps/desktop/src/renderer/components/FleetConsoleView.tsx'),
  overview: read('apps/desktop/src/renderer/components/FleetOverviewTab.tsx'),
  schedule: read('apps/desktop/src/renderer/components/FleetScheduleTab.tsx'),
  v6: read('apps/desktop/src/renderer/components/FleetV6View.tsx'),
};

test('Fleet Console exception alerts never expose raw IPC error messages', () => {
  for (const [view, source] of Object.entries(files)) {
    assert.doesNotMatch(source, /\(err as Error\)\.message/, view);
  }

  assert.match(files.console, /catch \{\s*setError\(t\('fleetConsole\.loadError'\)\);/s);
  assert.equal(
    (files.console.match(/reportMutationError\(error\);/g) ?? []).length,
    5,
    'all five Fleet mutations route through the outcome-aware error handler',
  );
  assert.match(files.console, /outcomeUnconfirmed/);
  assert.match(files.console, /outcomeUnconfirmedNoId/);
  assert.match(files.console, /Do not retry/);
  assert.match(files.console, /fleet-tx-/);

  for (const locale of ['en', 'es', 'fr', 'ja', 'vi', 'zh']) {
    const translations = JSON.parse(read('apps/desktop/src/renderer/i18n/locales/' + locale + '.json'));
    assert.ok(translations['fleetConsole.actionError'], locale + ' missing sanitized Fleet action error');
    assert.ok(translations['fleetConsole.outcomeUnconfirmed'], locale + ' missing outcome-unconfirmed action copy');
    assert.ok(translations['fleetConsole.outcomeUnconfirmedNoId'], locale + ' missing outcome-unconfirmed fallback copy');
  }

  assert.match(files.overview, /catch \{\s*setError\(t\('fleetOverview\.loadError'\)\);/s);
  assert.match(files.schedule, /catch \{\s*setQueueError\(t\('fleetSchedule\.queueLoadError'\)\);/s);
  for (const key of ['planError', 'enqueueError', 'queueActionError']) {
    assert.ok(files.schedule.includes("setError(t('fleetSchedule." + key + "'))"), key);
  }
  assert.equal(
    (files.schedule.match(/setError\(t\('fleetSchedule\.queueActionError'\)\);/g) ?? []).length,
    2,
  );

  assert.match(files.v6, /catch \{\s*setError\(t\('fleetV6\.loadError'\)\);/s);
  const catchCount = Object.values(files).reduce(
    (count, source) => count + (source.match(/catch \{/g) ?? []).length,
    0,
  );
  // Fleet Console now has two additional sanitized Fleet Audit read/verify handlers.
  assert.equal(catchCount, 15);

  for (const source of [files.console, files.overview, files.schedule, files.v6]) {
    assert.ok(source.includes('role="alert"'), 'localized error alerts remain accessible');
  }
});
