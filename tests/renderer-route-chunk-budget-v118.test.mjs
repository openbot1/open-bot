import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appSource = readFileSync(path.join(root, 'apps/desktop/src/renderer/App.tsx'), 'utf8');
const manifestPath = path.join(root, 'apps/desktop/dist/renderer/manifest.json');
const INITIAL_JS_GZIP_BUDGET_BYTES = 975_000;

// Kept in sync with route-only screens in App.tsx. ChatView, Sidebar and
// shared chat controls intentionally remain eager for a fast first response.
const lazyRoutes = [
  ['GroupView', 'GroupView'],
  ['ChannelsView', 'ChannelsView'],
  ['SettingsView', 'SettingsView'],
  ['ConnectedAppsView', 'ConnectedAppsView'],
  ['SkillsView', 'SkillsView'],
  ['MemoryView', 'MemoryView'],
  ['CanvasView', 'CanvasView'],
  ['AutomationsView', 'AutomationsView'],
  ['HarnessV2View', 'HarnessV2View'],
  ['TraceView', 'TraceView'],
  ['EventLogView', 'EventLogView'],
  ['VoiceSessionPanel', 'VoiceSessionPanel'],
  ['RunReplayView', 'RunReplayView'],
  ['AgUiPanel', 'agui/AgUiPanel'],
  ['InternetDataView', 'InternetDataView'],
  ['PlanReviewView', 'PlanReviewView'],
  ['AgentMarketplaceView', 'AgentMarketplaceView'],
  ['McpMarketplaceView', 'McpMarketplaceView'],
  ['McpAppsView', 'McpAppsView'],
  ['McpTasksView', 'McpTasksView'],
  ['McpTasksMonitorPanel', 'McpTasksMonitorPanel'],
  ['DoctorTeamPanel', 'DoctorTeamPanel'],
  ['A2aClientView', 'A2aClientView'],
  ['TeamView', 'TeamView'],
  ['ComputersView', 'ComputersView'],
  ['AcpControlCenterView', 'AcpControlCenterView'],
  ['FleetView', 'FleetView'],
  ['AgentTeamsView', 'AgentTeamsView'],
  ['AgentTeamsV2View', 'AgentTeamsV2View'],
  ['AgentTeamsV3View', 'AgentTeamsV3View'],
  ['FleetConsoleView', 'FleetConsoleView'],
  ['BotMarketplaceView', 'BotMarketplaceView'],
  ['PluginMarketplaceView', 'PluginMarketplaceView'],
  ['EventStreamView', 'EventStreamView'],
  ['EvalHarnessView', 'EvalHarnessView'],
  ['EvalV111View', 'EvalV111View'],
  ['EvalFleetDashboardView', 'EvalFleetDashboardView'],
  ['ToolsView', 'ToolsView'],
  ['OnboardingView', 'OnboardingView'],
  ['DashboardView', 'DashboardView'],
  ['PlanView', 'PlanView'],
];

test('non-chat desktop screens are dynamic imports behind the route Suspense boundary', () => {
  for (const [name, modulePath] of lazyRoutes) {
    assert.ok(
      appSource.includes(`const ${name} = lazy(() => import('./components/${modulePath}'));`),
      name + ' must be lazy-loaded from its route',
    );
    assert.ok(
      !appSource.includes(`import ${name} from './components/${modulePath}';`),
      name + ' must not be an eager static import',
    );
  }
  assert.ok(appSource.includes('<Suspense fallback='));
  assert.ok(appSource.includes('<ChatView'), 'the core chat surface remains in the eager App shell');
  assert.ok(appSource.includes('<Sidebar'), 'the navigation shell remains in the eager App shell');
});

test('production initial JavaScript stays within the gzip budget (entry plus static imports only)', (t) => {
  if (!existsSync(manifestPath)) {
    if (process.env.CI) {
      assert.fail('CI build did not produce apps/desktop/dist/renderer/manifest.json');
    }
    t.skip('run npm run build first to generate apps/desktop/dist/renderer/manifest.json');
    return;
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const entry = Object.entries(manifest).find(([, chunk]) => chunk.isEntry && chunk.file.endsWith('.js'));
  assert.ok(entry, 'Vite manifest must contain an HTML entry JavaScript chunk');

  const visited = new Set();
  let gzipBytes = 0;
  const visit = (key) => {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    assert.ok(chunk, 'manifest is missing statically imported chunk ' + key);
    if (chunk.file.endsWith('.js')) {
      const bytes = readFileSync(path.join(root, 'apps/desktop/dist/renderer', chunk.file));
      gzipBytes += gzipSync(bytes).byteLength;
    }
    for (const importedKey of chunk.imports ?? []) visit(importedKey);
  };
  visit(entry[0]);

  assert.ok(
    gzipBytes <= INITIAL_JS_GZIP_BUDGET_BYTES,
    `initial JS gzip budget exceeded: ${gzipBytes.toLocaleString('en-US')} bytes > ${INITIAL_JS_GZIP_BUDGET_BYTES.toLocaleString('en-US')} bytes (entry + static imports; dynamic route chunks excluded)`,
  );
});
