import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const appPath = fileURLToPath(new URL('../apps/desktop/src/renderer/App.tsx', import.meta.url));
const appSource = readFileSync(appPath, 'utf8');

const routeViews = [
  'GroupView',
  'ChannelsView',
  'SettingsView',
  'ConnectedAppsView',
  'SkillsView',
  'MemoryView',
  'CanvasView',
  'AutomationsView',
  'HarnessV2View',
  'TraceView',
  'EventLogView',
  'VoiceSessionPanel',
  'RunReplayView',
  'AgUiPanel',
  'InternetDataView',
  'AgentMarketplaceView',
  'McpMarketplaceView',
  'McpAppsView',
  'McpTasksView',
  'McpTasksMonitorPanel',
  'DoctorTeamPanel',
  'A2aClientView',
  'TeamView',
  'ComputersView',
  'AcpControlCenterView',
  'FleetView',
  'AgentTeamsView',
  'AgentTeamsV2View',
  'AgentTeamsV3View',
  'FleetConsoleView',
  'BotMarketplaceView',
  'PluginMarketplaceView',
  'EventStreamView',
  'EvalHarnessView',
  'EvalV111View',
  'EvalFleetDashboardView',
  'ToolsView',
  'DashboardView',
  'PlanView',
  'OnboardingView',
  'PlanReviewView',
];

test('secondary route views are loaded through React.lazy dynamic imports', () => {
  for (const viewName of routeViews) {
    const lazyDeclaration = new RegExp('const\\s+' + viewName + '\\s*=\\s*lazy\\(\\(\\)\\s*=>\\s*import\\(');
    assert.match(appSource, lazyDeclaration, viewName + ' must remain route-lazy');
    const eagerDefaultImport = new RegExp('import\\s+' + viewName + '\\s+from\\s+[\\'"]');
    assert.doesNotMatch(appSource, eagerDefaultImport, viewName + ' must not return to the initial static import graph');
  }
});

test('route rendering has a Suspense loading fallback', () => {
  const suspenseStart = appSource.indexOf('<Suspense');
  const routeStart = appSource.indexOf("view === 'dashboard'");
  const suspenseEnd = appSource.indexOf('</Suspense>');
  assert.ok(suspenseStart >= 0 && suspenseStart < routeStart && routeStart < suspenseEnd);
  assert.ok(appSource.includes('role="status"'));
  assert.ok(appSource.includes('data-testid="route-loading-fallback"'));
});

test('the app shell and primary chat path remain eager', () => {
  assert.ok(appSource.includes("import Sidebar from './components/Sidebar';"));
  assert.ok(appSource.includes("import ChatView,"));
  assert.doesNotMatch(appSource, /const\s+(?:Sidebar|ChatView)\s*=\s*lazy\(/);
});
