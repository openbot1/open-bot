import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(repo, path), 'utf8');

test('Voice v26 tool host emits only a read-only snapshot after tool execution', () => {
  const tools = read('packages/tools/src/voiceV26Tools.ts');
  assert.match(tools, /onStatusChanged\?: \(snapshot: VoiceV26StatusSnapshot\) => void/);
  assert.match(tools, /session\.statusSnapshot\(Date\.now\(\)\)/);
  assert.match(tools, /panel\.currentLevel\(\) \?\? panel\.snapshotNow\(\)\?\.level/);
  assert.match(tools, /panel\.update\(combined\)/);
  assert.match(tools, /opts\.onStatusChanged\?\./);
  assert.match(tools, /session\.snapshot\(\)\.closedAtMs !== null/);
  assert.match(tools, /opts\.onSessionClosed\?\./);
  assert.match(tools, /return result;/);
});

test('coordinator scopes Voice v26 status events to the requesting bot', () => {
  const coordinator = read('packages/core/src/coordinator/coordinator.ts');
  const kinds = read('packages/core/src/coordinator/types.ts');
  assert.match(coordinator, /getVoiceV26ToolOptions: host\?\.onVoiceV26StatusChanged/);
  assert.match(coordinator, /this\.emitEvent\(requesterBotId, 'voice-v26\.status', snapshot\)/);
  assert.match(coordinator, /this\.emitEvent\(requesterBotId, 'voice-v26\.closed', \{ sessionId \}\)/);
  assert.match(kinds, /\| 'voice-v26\.status'/);
  assert.match(kinds, /\| 'voice-v26\.closed'/);
});

test('main validates and bounds snapshots before exposing read-only IPC', () => {
  const main = read('apps/desktop/src/main/main.ts');
  assert.match(main, /function isVoiceV26StatusSnapshot\(value: unknown\)/);
  assert.match(main, /voiceV26StatusSnapshots\.size > 100/);
  assert.match(main, /case 'voice-v26\.status'/);
  assert.match(main, /case 'voice-v26\.closed'/);
  assert.match(main, /function forgetVoiceV26Status\(botId: string, value: unknown\)/);
  assert.match(main, /voiceV26StatusSnapshots\.delete\(\`\$\{botId\}:\$\{sessionId\}\`\)/);
  assert.match(main, /registerMainWindowIpcHandler\('voice-v26:list'/);
  assert.doesNotMatch(main, /registerMainWindowIpcHandler\('voice-v26:(?:start|stop|create|update)'/);
});

test('deleting a bot removes only that bot\'s cached Voice v26 snapshots', () => {
  const main = read('apps/desktop/src/main/main.ts');
  assert.match(main, /function forgetVoiceV26StatusesForBot\(botId: string\): void \{\s*for \(const \[key, entry\] of voiceV26StatusSnapshots\) \{\s*if \(entry\.botId === botId\) voiceV26StatusSnapshots\.delete\(key\);\s*\}\s*\}/);
  assert.match(
    main,
    /registerMainWindowIpcHandler\('bots:delete'[\s\S]*?settings\.bots = settings\.bots\.filter\(\(b\) => b\.id !== id\);\s*\/\/ A deleted bot must not leave orphaned Voice v26 rows in the read-only workspace\.\s*forgetVoiceV26StatusesForBot\(id\);/,
  );
});

test('preload exposes a typed read-only Voice v26 list method', () => {
  const preload = read('apps/desktop/src/main/preload.ts');
  const global = read('apps/desktop/src/renderer/global.d.ts');
  assert.match(preload, /voiceV26List: \(\) => ipcRenderer\.invoke\('voice-v26:list'\)/);
  assert.match(global, /voiceV26List\(\): Promise<VoiceV26StatusEntryView\[\]>/);
});

test('desktop Voice workspace polls the host and never supplies demo telemetry', () => {
  const app = read('apps/desktop/src/renderer/App.tsx');
  const panel = read('apps/desktop/src/renderer/components/VoiceSessionPanel.tsx');
  const workspace = read('apps/desktop/src/renderer/components/VoiceStatusWorkspaceV26.tsx');
  assert.match(app, /VoiceStatusWorkspaceV26/);
  assert.match(app, /setView\('voice-v26'\)/);
  assert.match(panel, /onOpenV26\?: \(\) => void/);
  assert.match(workspace, /window\.openBot\.voiceV26List\(\)/);
  assert.match(workspace, /VoiceStatusPanelV26 snapshot=\{selected\?\.snapshot \?\? null\}/);
  assert.doesNotMatch(workspace, /demoPreview/);
  assert.doesNotMatch(workspace, /demoVoiceV26StatusSnapshot/);
});

test('Voice v26 workspace clears stale live data when host polling fails', () => {
  const workspace = read('apps/desktop/src/renderer/components/VoiceStatusWorkspaceV26.tsx');
  assert.match(
    workspace,
    /catch \{\s*if \(active\) \{\s*\/\/ Never present an old host snapshot as live after the IPC source fails\.\s*setEntries\(\[\]\);\s*setSelectedKey\(''\);\s*setError\(t\('voice\.v26\.panel\.loadError'\)\);\s*\}/,
  );
  assert.match(workspace, /<p className="error" role="alert">\{error\}<\/p>/);
  assert.match(workspace, /\{!error \? <VoiceStatusPanelV26 snapshot=\{selected\?\.snapshot \?\? null\} \/> : null\}/);
});
