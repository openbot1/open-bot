import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const component = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DashboardView.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../apps/desktop/src/renderer/components/DashboardView.css', import.meta.url),
  'utf8',
);

test('dashboard overview retains its existing local data sources and aggregation', () => {
  assert.ok(component.includes("callOpenBot<SpendStatusData>('getUsage', bot.id)"));
  assert.ok(component.includes("callOpenBot<HarnessThreadLogView>('getHarnessThreadLog'"));
  assert.ok(component.includes("callOpenBot<{ total: number }>('getMemoryStatus'"));
  assert.ok(component.includes("callOpenBot<ComposioStateView>('getComposioState')"));
  assert.ok(component.includes('aggregateDashboard({'));
  assert.ok(component.includes('bots.map((b) => b.id)'));
});

test('dashboard uses real buttons for actionable metrics and bot navigation', () => {
  assert.ok(component.includes('return card.onClick ? ('));
  assert.ok(component.includes('className="dashboard-metric dashboard-metric-action"'));
  assert.ok(component.includes('className="dashboard-bot-link"'));
  assert.ok(!component.includes('<div\n                key={card.label}'));
  assert.ok(component.includes('aria-busy={loading}'));
});

test('dashboard activity panels expose labelled sections and a keyboard-scrollable table', () => {
  assert.ok(component.includes('aria-labelledby="dashboard-tools-heading"'));
  assert.ok(component.includes('aria-labelledby="dashboard-bots-heading"'));
  assert.ok(component.includes('role="region"'));
  assert.ok(component.includes('aria-label={t(\'dashboard.perBotToday\')}'));
  assert.ok(component.includes('<caption className="dashboard-sr-only">'));
  assert.equal((component.match(/scope="col"/g) || []).length, 4);
});

test('dashboard styling adapts to compact windows, reduced motion and forced colors', () => {
  assert.ok(styles.includes('grid-template-columns: repeat(auto-fit'));
  assert.ok(styles.includes('@media (max-width: 680px)'));
  assert.ok(styles.includes('@media (max-width: 390px)'));
  assert.ok(styles.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(styles.includes('@media (forced-colors: active)'));
  assert.ok(styles.includes('var(--bg-panel)'));
  assert.ok(styles.includes('var(--accent)'));
  assert.ok(styles.includes(':focus-visible'));
});

test('dashboard loading state announces the complete update atomically', () => {
  assert.ok(component.includes('aria-busy={loading}'));
  assert.ok(component.includes('role="status" aria-live="polite" aria-atomic="true" data-testid="dashboard-loading"'));
});
