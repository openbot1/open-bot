/**
 * Renderer route-splitting contract.
 *
 * The chat workspace remains eager; secondary destinations load only when
 * selected and share an accessible loading boundary.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');

test('chat stays eager while secondary destinations use dynamic imports', () => {
  assert.match(app, /import \{ lazy, Suspense,/);
  assert.match(app, /import ChatView, \{ type ChatMessageWithVision, type ChatStatus, type ToolEvent \}/);

  const lazyImports = [...app.matchAll(/const (\w+) = lazy\(\(\) => import\('\.\/components\/[^']+'\)\);/g)];
  assert.ok(lazyImports.length >= 40, `expected at least 40 lazy destination imports, found ${lazyImports.length}`);

  for (const name of [
    'SettingsView',
    'DashboardView',
    'WorkspacePanel',
    'AgentTeamsV3View',
    'FleetConsoleView',
    'EvalFleetDashboardView',
    'OnboardingView',
  ]) {
    assert.ok(lazyImports.some((match) => match[1] === name), `${name} must be loaded as a route chunk`);
  }

  assert.doesNotMatch(
    app,
    /^import\s+(?:GroupView|ChannelsView|SettingsView|ConnectedAppsView|SkillsView|MemoryView|CanvasView|AutomationsView|HarnessV2View|TraceView|EventLogView|VoiceSessionPanel|RunReplayView|AgUiPanel|PlanReviewView|InternetDataView|AgentMarketplaceView|McpMarketplaceView|McpAppsView|McpTasksView|McpTasksMonitorPanel|DoctorTeamPanel|A2aClientView|TeamView|ComputersView|AcpControlCenterView|FleetView|AgentTeamsView|AgentTeamsV2View|AgentTeamsV3View|FleetConsoleView|BotMarketplaceView|PluginMarketplaceView|EventStreamView|EvalHarnessView|EvalV111View|EvalFleetDashboardView|ToolsView|DashboardView|WorkspacePanel|PlanView|OnboardingView)\s+from\s+/m,
    'secondary destinations must not be statically imported into App',
  );
});

test('lazy route loading has a localized, accessible suspense fallback', () => {
  const start = app.indexOf('<main id="main-content"');
  const end = app.indexOf('</main>', start);
  assert.ok(start >= 0 && end > start, 'main route region must remain present');
  const region = app.slice(start, end);

  assert.match(region, /<Suspense/);
  assert.match(region, /role="status"/);
  assert.match(region, /aria-live="polite"/);
  assert.match(region, /t\('a2a\.loading'\)/);
  assert.match(region, /<\/Suspense>/);
});
