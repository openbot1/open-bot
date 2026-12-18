import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

const surfaces = [
  ['Sidebar.tsx', 'apps/desktop/src/renderer/components/Sidebar.tsx', 'toLocaleDateString(getLocale())'],
  ['A2A persistence alert', 'apps/desktop/src/renderer/components/A2aPersistAlert.tsx', 'toLocaleString(getLocale())'],
  ['Team settings', 'apps/desktop/src/renderer/components/TeamView.tsx', 'toLocaleDateString(getLocale())'],
  ['Bot Marketplace', 'apps/desktop/src/renderer/components/BotMarketplaceView.tsx', 'toLocaleDateString(getLocale())'],
  ['MCP Marketplace', 'apps/desktop/src/renderer/components/McpMarketplaceView.tsx', 'toLocaleDateString(getLocale())'],
  ['Automations', 'apps/desktop/src/renderer/components/AutomationsView.tsx', 'toLocaleString(getLocale())'],
  ['Group messages', 'apps/desktop/src/renderer/components/GroupView.tsx', 'toLocaleString(getLocale())'],
  ['Event Log time travel', 'apps/desktop/src/renderer/components/EventLogViewer.tsx', 'toLocaleString(getLocale())'],
  ['Crash Reports', 'apps/desktop/src/renderer/components/CrashReportsSection.tsx', 'toLocaleString(getLocale())'],
  ['Doctor', 'apps/desktop/src/renderer/components/DoctorPanel.tsx', 'toLocaleTimeString(getLocale())'],
  ['Computer Status', 'apps/desktop/src/renderer/components/ComputerStatusPanel.tsx', 'toLocaleTimeString(getLocale())'],
  ['AG-UI Activity Feed', 'apps/desktop/src/renderer/components/agui/ActivityFeed.tsx', 'toLocaleTimeString(getLocale())', "import { getLocale } from '../../i18n';"],
  ['Model Picker', 'apps/desktop/src/renderer/components/ModelPicker.tsx', 'toLocaleTimeString(getLocale())'],
  ['Agent Teams V3', 'apps/desktop/src/renderer/components/AgentTeamsV3View.tsx', 'toLocaleString(getLocale())'],
  ['Run Replay', 'apps/desktop/src/renderer/components/RunReplayView.tsx', 'toLocaleString(getLocale())'],
  ['Event Stream', 'apps/desktop/src/renderer/components/EventStreamView.tsx', 'toLocaleTimeString(getLocale())'],
  ['Event Log', 'apps/desktop/src/renderer/components/EventLogView.tsx', 'toLocaleString(getLocale())'],
  ['Plan Review', 'apps/desktop/src/renderer/components/PlanReviewView.tsx', 'toLocaleString(getLocale())'],
  ['Memory version history', 'apps/desktop/src/renderer/components/MemoryPanelV11.tsx', 'toLocaleString(getLocale())'],
  ['Unified Audit Log', 'apps/desktop/src/renderer/components/AuditLogV15Panel.tsx', 'toLocaleString(getLocale())'],
  ['Canvas', 'apps/desktop/src/renderer/components/CanvasView.tsx', 'toLocaleString(getLocale())'],
  ['Trace timeline', 'apps/desktop/src/renderer/components/TraceView.tsx', 'toLocaleString(getLocale())'],
  ['Risk settings audit', 'apps/desktop/src/renderer/components/RiskSettingsSection.tsx', 'toLocaleString(getLocale())'],
  ['Computers queue', 'apps/desktop/src/renderer/components/ComputersView.tsx', 'toLocaleString(getLocale())'],
  ['Memory timeline', 'apps/desktop/src/renderer/components/MemoryTimelineView.tsx', 'toLocaleString(getLocale(), {'],
  ['Memory notes', 'apps/desktop/src/renderer/components/MemoryNotesView.tsx', 'toLocaleString(getLocale())'],
  ['Verbatim memory', 'apps/desktop/src/renderer/components/VerbatimMemoryView.tsx', 'toLocaleString(getLocale())'],
  ['Internet Data', 'apps/desktop/src/renderer/components/InternetDataView.tsx', 'toLocaleString(getLocale())'],
  ['Harness V2', 'apps/desktop/src/renderer/components/HarnessV2View.tsx', 'toLocaleString(getLocale())'],
  ['ACP Control Center', 'apps/desktop/src/renderer/components/AcpControlCenterView.tsx', 'toLocaleString(getLocale())'],
  ['Eval Fleet Dashboard', 'apps/desktop/src/renderer/components/EvalFleetDashboardView.tsx', 'toLocaleString(getLocale())'],
];

test('visible workbench date and time labels use the active renderer locale', () => {
  for (const [label, path, localizedCall, localeImport = "import { getLocale } from '../i18n';"] of surfaces) {
    const source = read(path);
    assert.ok(source.includes(localeImport), label + ' must read the active locale');
    assert.ok(source.includes(localizedCall), label + ' must pass the active locale to Intl formatting');
    assert.doesNotMatch(
      source,
      /\.toLocale(?:String|DateString|TimeString)\(\)/,
      label + ' must not fall back to the host default locale',
    );
  }
});
